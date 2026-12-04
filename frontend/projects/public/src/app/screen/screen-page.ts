import { Component, DestroyRef, computed, effect, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { SnapshotStore } from '../data/snapshot-store';
import { PublicMatch } from '../data/snapshot';
import { gridColumns } from './screen-layout';
import { FitText } from './fit-text';
import { CallPlayback, englishVoices, playCall, playChime } from 'shared';

/** A call to show full-screen: which court, which match. */
interface Announcement {
  key: string;
  court: number;
  match: PublicMatch;
}

/** How often the screen checks for new calls (the laptop serves live data, so a few seconds is enough). */
const POLL_MS = 4000;

/**
 * Full-screen court display for a TV at the venue (CLAUDE.md): every court with its match, free courts,
 * courts not in use, and the next matches. When a match is called it fills the screen for the tournament's
 * announcement time (default 30 s), one call after another if several come at once.
 * Public data only: names, clubs, event and round — never seeds or levels.
 *
 * Spoken calls: when the laptop's live data carries "speech" (never the website files), each new call is also
 * said out loud — chime, then court, event and players (recordings or the computer voice), once or twice.
 * Browsers only play sound after a click, so the screen shows "Turn on sound" until someone clicks it.
 */
@Component({
  selector: 'app-screen-page',
  imports: [DatePipe, FitText],
  templateUrl: './screen-page.html',
  styleUrl: './screen-page.css',
})
export class ScreenPage {
  protected readonly store = inject(SnapshotStore);
  protected readonly now = signal(Date.now());
  protected readonly courts = computed(() => this.store.data()?.courts ?? []);
  protected readonly upNext = computed(() => (this.store.data()?.upNext ?? []).slice(0, 4));
  protected readonly announceSeconds = computed(() => this.store.data()?.screen?.announceSeconds ?? 30);

  /** Calls waiting to be shown, oldest first. */
  private readonly pending = signal<Announcement[]>([]);
  protected readonly showing = signal<Announcement | null>(null);
  /** When the current announcement ends (ms), for the progress bar. */
  protected readonly showingUntil = signal(0);
  /** Matches already on court or already announced (match id + when it was called). */
  private readonly seen = new Set<string>();
  private seeded = false;
  private hideTimer: ReturnType<typeof setTimeout> | null = null;

  /** Spoken calls for matches on court, from the laptop's live data. */
  protected readonly speech = computed(() => this.store.data()?.speech ?? null);
  protected readonly soundOn = signal(false);
  /** Which part of the call is being said (to light it on screen); -1 when quiet. */
  protected readonly speaking = signal(-1);
  private playback: CallPlayback | null = null;

  /** Turns sound on (needs a click) and plays the chime once so the venue knows it works. */
  protected enableSound(): void {
    this.soundOn.set(true);
    void playChime(this.speech()?.chime ?? 'tring');
    if (typeof speechSynthesis !== 'undefined') speechSynthesis.getVoices();
  }

  /** Names are hidden for a match where a player asked not to be announced. */
  protected hidden(id: number): boolean {
    return this.speech()?.calls[String(id)]?.hideNames ?? false;
  }

  /** Shape of the court grid area (width / height): the window minus the header and "Up next" bar. */
  private readonly gridAspect = signal(ScreenPage.measure());
  private static measure(): number {
    if (typeof window === 'undefined' || !window.innerHeight) return 16 / 9 / 0.78;
    return window.innerWidth / (window.innerHeight * 0.78);
  }

  /** Columns for the court grid: the biggest court boxes for this number of courts on this screen. */
  protected readonly columns = computed(() => gridColumns(this.courts().length, this.gridAspect()));

  protected readonly progress = computed(() => {
    const total = this.announceSeconds() * 1000;
    return Math.max(0, Math.min(1, (this.showingUntil() - this.now()) / total));
  });

  constructor() {
    this.store.pollEvery(POLL_MS);
    const clock = setInterval(() => this.now.set(Date.now()), 250);
    const onResize = () => this.gridAspect.set(ScreenPage.measure());
    if (typeof window !== 'undefined') window.addEventListener('resize', onResize);
    inject(DestroyRef).onDestroy(() => {
      clearInterval(clock);
      if (typeof window !== 'undefined') window.removeEventListener('resize', onResize);
      if (this.hideTimer) clearTimeout(this.hideTimer);
      this.playback?.stop();
      this.store.pollEvery(30000);
    });

    // New calls: a court whose match (or its call time) is new since the screen opened.
    effect(() => {
      const courts = this.courts();
      if (!this.store.data()) return;
      const fresh: Announcement[] = [];
      for (const c of courts) {
        if (!c.match) continue;
        const key = `${c.match.id}@${c.match.calledAt ?? ''}`;
        if (this.seen.has(key)) continue;
        this.seen.add(key);
        // Matches already on court when the screen opens are not announced again.
        if (this.seeded) fresh.push({ key, court: c.court, match: c.match });
      }
      this.seeded = true;
      if (fresh.length > 0) {
        fresh.sort((a, b) => (a.match.calledAt ?? '').localeCompare(b.match.calledAt ?? ''));
        this.pending.update((p) => [...p, ...fresh]);
        this.next();
      }
    });
  }

  /** Shows the next waiting call, if nothing is showing. */
  private next(): void {
    if (this.showing()) return;
    const [first, ...rest] = this.pending();
    if (!first) return;
    this.pending.set(rest);
    this.showing.set(first);
    const ms = this.announceSeconds() * 1000;
    this.showingUntil.set(Date.now() + ms);
    // The call stays up for the announcement time, and longer if it is still being said.
    const timer = new Promise<void>((res) => (this.hideTimer = setTimeout(res, ms)));
    const sp = this.speech();
    const call = sp?.calls[String(first.match.id)];
    let spoken: Promise<void> = Promise.resolve();
    if (this.soundOn() && sp?.speak && call) {
      this.playback = playCall(
        call.segments,
        { chime: sp.chime, twice: sp.twice, voice: englishVoices()[0] ?? null },
        (i) => this.speaking.set(i),
      );
      spoken = this.playback.done;
    }
    void Promise.all([timer, spoken]).then(() => {
      if (this.showing() !== first) return;
      this.playback = null;
      this.showing.set(null);
      this.next();
    });
  }

  /** "Round 1 · Match 3" -> shown under the event name. */
  protected round(m: PublicMatch): string {
    return m.label;
  }
}
