import { Component, computed, effect, inject, input, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ChangeView, DrawSheets, DrawSummary, EventEntries, MatchView, PlayedDots, PlayedDotsView, SideName, playedDotsOf, scoreText } from 'shared';
import { PlayApi } from '../api/play-api';
import { TournamentApi } from '../api/tournament-api';
import { openDrawPrint } from '../print/open-draw-print';
import { errorMessage } from '../api/error-message';
import { ScoreForm } from '../play/score-form';
import { checkScores, rowsFrom } from '../play/score';

/** The Edit draw view choice, kept per laptop; bracket sheets are the default. */
function savedView(): 'sheet' | 'list' {
  try {
    return localStorage.getItem('editDrawView') === 'list' ? 'list' : 'sheet';
  } catch {
    return 'sheet';
  }
}

const TAGS: Record<string, { text: string; cls: string }> = {
  Done: { text: 'PLAYED', cls: 'played' },
  OnCourt: { text: 'ON COURT', cls: 'warn' },
  Ready: { text: 'NOT PLAYED', cls: 'info' },
  Waiting: { text: 'NOT PLAYED', cls: 'info' },
  Bye: { text: 'BYE', cls: 'played' },
};

/** Change any match at any time (prototype layout). Every change needs a reason and is logged. */
@Component({
  selector: 'app-edit-draw-page',
  imports: [FormsModule, ScoreForm, DatePipe, DrawSheets, PlayedDotsView],
  templateUrl: './edit-draw-page.html',
  styleUrl: './edit-draw-page.css',
})
export class EditDrawPage {
  private readonly api = inject(PlayApi);
  private readonly tournaments = inject(TournamentApi);
  readonly id = input.required<string>();

  protected readonly events = signal<DrawSummary[]>([]);
  protected readonly eventId = signal<number | null>(null);
  protected readonly matches = signal<MatchView[]>([]);
  protected readonly entries = signal<EventEntries[]>([]);
  protected readonly log = signal<ChangeView[]>([]);
  protected readonly selected = signal<MatchView | null>(null);
  protected readonly rows = signal<[string, string][]>([]);
  protected readonly impacts = signal<string[]>([]);
  protected readonly reason = signal('');
  protected readonly takeOut = signal<SideName>('A');
  protected readonly putIn = signal('');
  protected readonly withdrawSide = signal<SideName | null>(null);
  /** A match with one known player and one place still waiting ("Loser of R1-4"): what to change. */
  protected readonly waitAction = signal<'swapKnown' | 'fillOpen' | 'bye'>('swapKnown');
  /** On a bye the admin gave: put the original place back ("Loser of R1-4"). */
  protected readonly undoBye = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly done = signal<string | null>(null);
  protected readonly busy = signal(false);
  /** Printed sheets go on the boards, so seeds are left off unless the admin asks (and is warned). */
  protected readonly printSeeds = signal(false);
  protected readonly score = scoreText;
  protected readonly tags = TAGS;
  /** Bracket sheets (default, like the Excel brackets) or the match list. Remembered on this laptop. */
  protected readonly view = signal<'sheet' | 'list'>(savedView());
  /** Choosing the "Put in" player by clicking them on the bracket. */
  protected readonly picking = signal(false);

  protected readonly eventName = computed(() => this.events().find((e) => e.eventId === this.eventId())?.name ?? '');
  protected readonly eventMatches = computed(() =>
    this.matches().filter((m) => m.eventId === this.eventId() && m.status !== 'Void'),
  );
  protected readonly isRoundRobin = computed(
    () => this.events().find((e) => e.eventId === this.eventId())?.plannedFormat === 'RoundRobin',
  );
  /** All of the event's matches (the bracket needs every position, empty ones included). */
  protected readonly sheetMatches = computed(() => this.matches().filter((m) => m.eventId === this.eventId()));
  /** The tournament's promised minimum matches (null = off): dots beside each name in flights. */
  protected readonly minMatches = signal<number | null>(null);
  protected readonly dotsOf = computed(() => playedDotsOf(this.sheetMatches(), this.minMatches()));
  protected dots(names: string | null | undefined): PlayedDots | undefined {
    return names ? this.dotsOf()?.(names) : undefined;
  }

  /** Matches a correction would change, read from the preview lines ("Flight A · Round 2 (A2-1): …"). */
  protected readonly impactCodes = computed(() => {
    const lines = this.impacts();
    if (lines.length === 0 || lines[0].startsWith('Same winner')) return [];
    return lines.flatMap((l) => [...l.matchAll(/\(([A-Z0-9]+-[A-Z0-9]+)\):/g)].map((x) => x[1]));
  });

  /** "Pick on bracket" is offered in the bracket view whenever the panel has a "Put in" choice. */
  protected readonly canPickOnSheet = computed(() => this.view() === 'sheet' && !this.isRoundRobin());

  /** "Put in" choices: players of other unplayed matches (swap) and the wait list (replace). */
  protected readonly candidates = computed(() => {
    const sel = this.selected();
    const swaps = this.eventMatches()
      .filter((m) => m.status !== 'Done' && m.id !== sel?.id)
      .flatMap((m) =>
        (['A', 'B'] as SideName[])
          .map((s) => ({ s, side: s === 'A' ? m.a : m.b }))
          .filter((o) => o.side !== null)
          .map((o) => ({ value: `swap:${m.id}:${o.s}`, label: `${o.side!.names} (from ${m.code})` })),
      );
    const inDraw = new Set(this.eventMatches().flatMap((m) => [m.a?.entryId, m.b?.entryId]));
    const ev = this.entries().find((e) => e.eventId === this.eventId());
    const waits = (ev?.entries ?? [])
      .filter((e) => !inDraw.has(e.id) && !e.hidden)
      .map((e, i) => ({ value: `wait:${e.id}`, label: `${e.names} (wait list #${i + 1})` }));
    return [...swaps, ...waits];
  });

  protected readonly drawEntries = computed(() => {
    const seen = new Map<number, string>();
    this.sheetMatches().forEach((m) => [m.a, m.b].forEach((s) => s && seen.set(s.entryId, s.names)));
    return [...seen.entries()].map(([id, names]) => ({ id, names }));
  });

  /** Entries of this event that have withdrawn (their round-robin matches are Void). */
  protected readonly withdrawnIds = computed(
    () =>
      new Set(
        (this.entries().find((e) => e.eventId === this.eventId())?.entries ?? []).filter((e) => e.withdrawn).map((e) => e.id),
      ),
  );
  protected readonly activePlayers = computed(() => this.drawEntries().filter((e) => !this.withdrawnIds().has(e.id)));
  protected readonly withdrawnPlayers = computed(() =>
    this.drawEntries().filter((e) => this.withdrawnIds().has(e.id)).map((e) => e.names),
  );

  /** Undo a played result (or walkover): back to not played. */
  protected readonly undoMode = signal(false);
  /** Put the original player back in this place (undo a replacement from the wait list). */
  protected readonly restoreSideOf = signal<SideName | null>(null);

  /** Places in an unplayed match where someone was replaced from the wait list (can be put back). */
  protected replacedSides(m: MatchView): { side: SideName; original: string; current: string }[] {
    if (m.status === 'Done') return [];
    const out: { side: SideName; original: string; current: string }[] = [];
    if (m.aReplaced && m.a) out.push({ side: 'A', original: m.aReplaced, current: m.a.names });
    if (m.bReplaced && m.b) out.push({ side: 'B', original: m.bReplaced, current: m.b.names });
    return out;
  }

  // Bring a withdrawn player back into a round robin.
  protected readonly withdrawnEntries = computed(() => this.drawEntries().filter((e) => this.withdrawnIds().has(e.id)));
  protected readonly back = signal<{
    id: number;
    names: string;
    matches: number;
    played: number;
    unplayed: number;
    walkovers: number;
  } | null>(null);
  protected readonly bReason = signal('');
  protected readonly bUndoWalkovers = signal(true);

  // Withdrawal from a round robin: its own player choice, reason and in-page confirmation.
  protected readonly wPick = signal('');
  protected readonly wReason = signal('');
  protected readonly wConfirm = signal<{ id: number; names: string; matches: number } | null>(null);

  protected readonly check = computed(() => {
    const m = this.selected();
    return m ? checkScores(m.format, this.rows()) : null;
  });

  /** The impact box above the reason: what a correction would change. */
  protected readonly impact = computed(() => {
    const m = this.selected();
    const c = this.check();
    if (!m || m.status !== 'Done' || !c) return null;
    if (this.undoMode()) {
      const u = this.impacts();
      if (u.length === 0) return { tone: 'plain', title: 'Checking what undoing it changes…', lines: [] as string[] };
      return u.length === 1 ? { tone: 'ok', title: u[0], lines: [] as string[] } : { tone: 'warn', title: '⚠ ' + u[0], lines: u.slice(1) };
    }
    const changed = JSON.stringify(c.games) !== JSON.stringify(m.games);
    if (!changed) return { tone: 'plain', title: 'Change a score above to see what it affects.', lines: [] as string[] };
    if (!c.winner) return { tone: 'warn', title: 'That is not a complete, valid score.', lines: [] as string[] };
    const lines = this.impacts();
    if (lines.length === 0) return { tone: 'plain', title: 'Checking what this changes…', lines: [] as string[] };
    if (lines[0].startsWith('Same winner')) return { tone: 'ok', title: lines[0], lines: [] as string[] };
    return { tone: 'warn', title: '⚠ ' + lines[0], lines: lines.slice(1) };
  });

  protected readonly applyNote = computed(() => {
    const m = this.selected();
    if (!m) return '';
    const ready =
      m.status === 'Done'
        ? this.undoMode() || (!!this.check()?.winner && this.impact()?.tone !== 'plain')
        : !!this.putIn() || !!this.withdrawSide() || this.undoBye() || !!this.restoreSideOf() ||
          (!!this.waiting() && this.waitAction() === 'bye');
    if (ready && !this.reason().trim()) return 'Add a reason to apply.';
    if (this.withdrawSide()) {
      const winner = this.withdrawSide() === 'A' ? m.b : m.a;
      return `${winner?.names} wins by walkover.`;
    }
    if (this.putIn()) return 'The public site updates right away.';
    return '';
  });

  /** The empty side of a bye match (one player, the other place is a bye), or null. */
  protected readonly byeSide = computed((): SideName | null => {
    const m = this.selected();
    if (!m || m.status === 'Done') return null;
    if (!m.a && m.aNote === 'Bye' && m.b) return 'A';
    if (!m.b && m.bNote === 'Bye' && m.a) return 'B';
    return null;
  });

  /** What filling the bye will do, shown before applying. */
  protected readonly fillNote = computed(() => {
    const [kind, a, b] = this.putIn().split(':');
    if (!kind) return 'Choose a player from another unplayed match, or someone from the wait list.';
    const option = this.candidates().find((o) => o.value === this.putIn());
    const name = option?.label.replace(/ \(.*\)$/, '') ?? 'The player';
    if (kind === 'wait') return `${name} joins the draw from the wait list.`;
    const from = this.eventMatches().find((m) => m.id === Number(a));
    const opponent = b === 'A' ? from?.b : from?.a;
    return opponent
      ? `${name} moves here from ${from?.code}; ${opponent.names} then has a bye instead.`
      : `${name} moves here from ${from?.code}.`;
  });

  /**
   * One player known, the other place still waiting for a player from the draw ("Loser of R1-4").
   * `open` is the waiting place, `known` the player already there.
   */
  protected readonly waiting = computed(() => {
    const m = this.selected();
    if (!m || m.status === 'Done') return null;
    if (!m.a && m.b && m.aNote !== 'Bye' && m.aFrom) return { open: 'A' as SideName, known: m.b, from: m.aFrom };
    if (!m.b && m.a && m.bNote !== 'Bye' && m.bFrom) return { open: 'B' as SideName, known: m.a, from: m.bFrom };
    return null;
  });

  /** What the chosen change on a waiting match will do, shown before applying. */
  protected readonly waitNote = computed(() => {
    const w = this.waiting();
    if (!w) return '';
    const from = this.lowerFirst(w.from);
    if (this.waitAction() === 'bye') {
      return `${w.known.names} goes through as if they had won. The ${from} will then have no match in this flight.`;
    }
    const [kind, a, b] = this.putIn().split(':');
    if (!kind) {
      return this.waitAction() === 'swapKnown'
        ? `Choose who takes ${w.known.names}'s place: a player from another unplayed match (they swap), or someone from the wait list.`
        : `Choose a player from another unplayed match, or someone from the wait list, to play ${w.known.names}.`;
    }
    const option = this.candidates().find((o) => o.value === this.putIn());
    const name = option?.label.replace(/ \(.*\)$/, '') ?? 'The player';
    if (this.waitAction() === 'swapKnown') {
      return kind === 'wait'
        ? `${name} replaces ${w.known.names}, who leaves the draw.`
        : `${name} and ${w.known.names} swap places.`;
    }
    const donor = this.eventMatches().find((m) => m.id === Number(a));
    const left = b === 'A' ? donor?.b : donor?.a;
    const moved = kind === 'wait' ? `${name} joins from the wait list` : `${name} moves here from ${donor?.code}`;
    const alsoBye = kind === 'swap' && left ? ` ${left.names} then has a bye.` : '';
    return `${moved} to play ${w.known.names}. The ${from} will have no match in this flight.${alsoBye}`;
  });

  protected readonly canApply = computed(() => {
    const m = this.selected();
    if (!m || this.busy() || !this.reason().trim()) return false;
    if (m.status === 'Done') {
      if (this.undoMode()) return this.impacts().length > 0;
      return !!this.check()?.winner && JSON.stringify(this.check()?.games) !== JSON.stringify(m.games);
    }
    if (this.undoBye() || this.restoreSideOf()) return true;
    if (this.waiting() && this.waitAction() === 'bye') return true;
    return !!this.putIn() || !!this.withdrawSide();
  });

  /** "Loser of R1-4" -> "loser of R1-4". */
  protected lowerFirst(s: string | undefined): string {
    return s ? s.charAt(0).toLowerCase() + s.slice(1) : '';
  }

  protected setWaitAction(a: 'swapKnown' | 'fillOpen' | 'bye'): void {
    this.waitAction.set(a);
    this.putIn.set('');
  }

  protected toggleUndoBye(): void {
    this.undoBye.set(!this.undoBye());
    if (this.undoBye()) this.putIn.set('');
  }

  constructor() {
    effect(() => this.loadAll());
  }

  private tid(): number {
    return Number(this.id());
  }

  private loadAll(): void {
    this.api.draws(this.tid()).subscribe({
      next: (s) => {
        const locked = s.filter((e) => e.locked);
        this.events.set(locked);
        if (this.eventId() === null && locked.length > 0) this.eventId.set(locked[0].eventId);
      },
      error: (e: unknown) => this.error.set(errorMessage(e)),
    });
    this.api.matches(this.tid()).subscribe({
      next: (ms) => {
        this.matches.set(ms);
        const sel = this.selected();
        if (sel) this.selected.set(ms.find((m) => m.id === sel.id) ?? null);
      },
    });
    this.tournaments.entries(this.tid()).subscribe({ next: (e) => this.entries.set(e) });
    this.tournaments.get(this.tid()).subscribe({ next: (t) => this.minMatches.set(t.minMatches ?? null), error: () => undefined });
    this.api.changes(this.tid()).subscribe({ next: (c) => this.log.set(c) });
  }

  protected pickEvent(id: number): void {
    this.eventId.set(id);
    this.selected.set(null);
    this.picking.set(false);
    this.impacts.set([]);
    this.wPick.set('');
    this.wReason.set('');
    this.wConfirm.set(null);
    this.back.set(null);
  }

  protected pick(m: MatchView): void {
    this.selected.set(m);
    this.rows.set(rowsFrom(m.format, m.games));
    this.impacts.set([]);
    this.reason.set('');
    this.putIn.set('');
    this.takeOut.set('A');
    this.withdrawSide.set(null);
    this.waitAction.set('swapKnown');
    this.undoBye.set(false);
    this.picking.set(false);
    this.undoMode.set(false);
    this.restoreSideOf.set(null);
    this.done.set(null);
    this.error.set(null);
  }

  protected detail(m: MatchView): string {
    if (m.status === 'Done') {
      const w = m.winner === 'A' ? m.a : m.b;
      return `Won by ${w?.names ?? ''} · ${scoreText(m.games, m.walkover)}`;
    }
    if (m.status === 'OnCourt') return `On court ${m.court}`;
    if (m.status === 'Ready') return 'Ready to play';
    if (m.status === 'Bye') return 'Bye';
    return 'Players not known yet';
  }

  protected onRows(rows: [string, string][]): void {
    this.rows.set(rows);
    this.impacts.set([]);
    const m = this.selected();
    const c = checkScores(m!.format, rows);
    if (m && m.status === 'Done' && c.winner && JSON.stringify(c.games) !== JSON.stringify(m.games)) {
      this.api.previewCorrection(m.id, c.games).subscribe({
        next: (lines) => this.impacts.set(lines),
        error: (e: unknown) => this.impacts.set([errorMessage(e)]),
      });
    }
  }

  protected setPutIn(v: string): void {
    this.putIn.set(v);
    if (v) {
      this.withdrawSide.set(null);
      this.undoBye.set(false);
    }
  }

  protected toggleWithdraw(side: SideName): void {
    this.withdrawSide.set(this.withdrawSide() === side ? null : side);
    if (this.withdrawSide()) this.putIn.set('');
  }

  protected apply(): void {
    const m = this.selected();
    if (!m || !this.canApply()) return;
    this.busy.set(true);
    const reason = this.reason();
    const ok = (msg: string) => () => this.after(msg);
    const err = (e: unknown) => this.fail(e);
    if (m.status === 'Done' && this.undoMode()) {
      this.api.undoResult(m.id, reason).subscribe({ next: ok('Result undone — the match is back to not played.'), error: err });
    } else if (this.restoreSideOf()) {
      this.api.restoreOriginal(m.id, this.restoreSideOf()!, reason).subscribe({ next: ok('The original player is back.'), error: err });
    } else if (m.status === 'Done') {
      this.api.correct(m.id, this.check()!.games, reason).subscribe({ next: ok('Result corrected. The public site updates shortly.'), error: err });
    } else if (this.withdrawSide()) {
      const winner: SideName = this.withdrawSide() === 'A' ? 'B' : 'A';
      this.api.walkover(m.id, winner, reason).subscribe({ next: ok('Walkover saved.'), error: err });
    } else if (this.undoBye() && this.byeSide()) {
      this.api.restoreSide(m.id, this.byeSide()!, reason).subscribe({ next: ok('Bye undone.'), error: err });
    } else if (this.waiting() && this.waitAction() === 'bye') {
      const w = this.waiting()!;
      this.api.giveBye(m.id, w.open, reason).subscribe({ next: ok(`${w.known.names} has a bye.`), error: err });
    } else {
      const [kind, a, b] = this.putIn().split(':');
      // Bye or "put another player in": into the empty/waiting place. Otherwise the place of the player taken out.
      const w = this.waiting();
      const bye = this.byeSide() ?? (w && this.waitAction() === 'fillOpen' ? w.open : null);
      const side = bye ?? (w ? (w.open === 'A' ? 'B' : 'A') : this.takeOut());
      if (kind === 'swap') {
        this.api.swap(m.id, side, Number(a), b as SideName, reason).subscribe({
          next: ok(bye ? 'Bye filled — the player was moved into this match.' : 'Players swapped. Both match cards are reprinted if they were already called.'),
          error: err,
        });
      } else {
        this.api.replace(m.id, side, Number(a), reason).subscribe({
          next: ok(bye ? 'Bye filled from the wait list.' : 'Player replaced.'),
          error: err,
        });
      }
    }
  }

  /** Step 1: player and reason chosen; show the confirmation in the page. */
  protected askWithdraw(): void {
    const e = this.activePlayers().find((p) => String(p.id) === this.wPick());
    if (!e || !this.wReason().trim()) return;
    const matches = this.sheetMatches().filter((m) => m.a?.entryId === e.id || m.b?.entryId === e.id).length;
    this.wConfirm.set({ id: e.id, names: e.names, matches });
  }

  /** Step 2: confirmed. */
  protected withdraw(): void {
    const c = this.wConfirm();
    if (!c) return;
    this.busy.set(true);
    this.api.withdraw(c.id, this.wReason().trim()).subscribe({
      next: () => {
        this.wConfirm.set(null);
        this.wPick.set('');
        this.wReason.set('');
        this.after(`${c.names} withdrawn from the round robin.`);
      },
      error: (e: unknown) => {
        this.wConfirm.set(null);
        this.fail(e);
      },
    });
  }

  /** "Olivia Lopez withdrew from the round robin" for a Void match. */
  protected voidReason(m: MatchView): string {
    const gone = [m.a, m.b].filter((s) => s && this.withdrawnIds().has(s.entryId)).map((s) => s!.names);
    return gone.length > 0 ? `${gone.join(' and ')} withdrew from the round robin` : 'it was cancelled';
  }

  private after(message: string): void {
    this.busy.set(false);
    this.done.set(message);
    this.reason.set('');
    this.putIn.set('');
    this.withdrawSide.set(null);
    this.waitAction.set('swapKnown');
    this.undoBye.set(false);
    this.picking.set(false);
    this.undoMode.set(false);
    this.restoreSideOf.set(null);
    this.back.set(null);
    this.bReason.set('');
    this.loadAll();
  }

  private fail(e: unknown): void {
    this.busy.set(false);
    this.error.set(errorMessage(e));
  }

  /** Opens the A4 landscape print page: one flight, or (null) every flight / the round-robin grid. */
  protected printSheets(flight: string | null): void {
    const eventId = this.eventId();
    if (eventId !== null) openDrawPrint(this.tid(), eventId, flight, this.printSeeds());
  }

  protected setView(v: 'sheet' | 'list'): void {
    this.view.set(v);
    this.picking.set(false);
    try {
      localStorage.setItem('editDrawView', v);
    } catch {
      // Not remembered; nothing else to do.
    }
  }

  /** A match clicked on the bracket or the round-robin grid. */
  protected pickCode(code: string): void {
    if (this.picking()) return;
    const m = this.sheetMatches().find((x) => x.code === code);
    if (m) this.pick(m);
  }

  protected togglePicking(): void {
    this.picking.set(!this.picking());
  }

  /** A player clicked on the bracket while picking: they become the "Put in" choice. */
  protected pickPlayer(p: { code: string; side: 'A' | 'B' }): void {
    const m = this.sheetMatches().find((x) => x.code === p.code);
    const value = m ? `swap:${m.id}:${p.side}` : '';
    if (!this.candidates().some((o) => o.value === value)) {
      this.error.set('Pick a player in another match that has not been played.');
      return;
    }
    this.error.set(null);
    this.setPutIn(value);
    this.picking.set(false);
  }

  protected toggleUndo(): void {
    const m = this.selected();
    if (!m) return;
    const on = !this.undoMode();
    this.undoMode.set(on);
    this.impacts.set([]);
    this.rows.set(rowsFrom(m.format, m.games));
    if (on) {
      this.api.previewUndo(m.id).subscribe({
        next: (lines) => this.impacts.set(lines),
        error: (e: unknown) => this.fail(e),
      });
    }
  }

  protected toggleRestoreOriginal(side: SideName): void {
    this.restoreSideOf.set(this.restoreSideOf() === side ? null : side);
    if (this.restoreSideOf()) {
      this.putIn.set('');
      this.withdrawSide.set(null);
    }
  }

  /** Step 1 of "Bring back": show what comes back, in the page. */
  protected askBringBack(entryId: number): void {
    const e = this.withdrawnEntries().find((x) => x.id === entryId);
    if (!e) return;
    const mine = this.sheetMatches().filter((m) => m.a?.entryId === e.id || m.b?.entryId === e.id);
    const lostWalkover = (m: MatchView) =>
      m.walkover && ((m.a?.entryId === e.id && m.winner === 'B') || (m.b?.entryId === e.id && m.winner === 'A'));
    const played = mine.filter((m) => m.status === 'Done' && !m.walkover).length;
    const walkovers = mine.filter(lostWalkover).length;
    this.back.set({ id: e.id, names: e.names, matches: mine.length, played, unplayed: mine.length - played - walkovers, walkovers });
    this.bUndoWalkovers.set(true);
    this.bReason.set('');
  }

  /** Step 2: confirmed. */
  protected bringBack(): void {
    const b = this.back();
    if (!b || !this.bReason().trim()) return;
    this.busy.set(true);
    this.api.restoreEntry(b.id, this.bReason().trim(), b.walkovers > 0 && this.bUndoWalkovers()).subscribe({
      next: () => this.after(`${b.names} is back in the round robin.`),
      error: (e: unknown) => this.fail(e),
    });
  }
}
