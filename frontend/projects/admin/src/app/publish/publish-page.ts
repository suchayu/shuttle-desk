import { Component, DestroyRef, effect, inject, input, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { PublishStatus } from 'shared';
import { PlayApi } from '../api/play-api';
import { TournamentApi } from '../api/tournament-api';
import { errorMessage } from '../api/error-message';
import { siteUrl } from '../site-url';

/** Shows what the public website has and lets the scorer publish now or pause publishing. */
@Component({
  selector: 'app-publish-page',
  imports: [DatePipe, FormsModule],
  template: `
    @if (error(); as msg) {
      <p class="error" role="alert">{{ msg }}</p>
    }
    @if (status(); as s) {
      <div class="layout">
        <section class="card stack" aria-labelledby="st">
          <h2 id="st">Public website</h2>
          @if (shown()) {
            <div class="ok-box stack shown-box">
              <span>✓ This tournament is on the website. Visitors can pick it from the tournament list.</span>
              <button type="button" class="hide-btn" (click)="setShown(false)" [disabled]="busy()">Hide from website</button>
            </div>
          } @else {
            <div class="warn-box stack">
              <span>This tournament is not on the website yet.</span>
              <button type="button" class="btn-primary" (click)="setShown(true)" [disabled]="busy()">Show on website</button>
            </div>
          }
          <p class="muted small">
            {{ s.shownTournamentIds.length }} tournament{{ s.shownTournamentIds.length === 1 ? '' : 's' }} on the
            website. It opens on today's tournament, else the next upcoming one, else the most recent; visitors can
            switch to any other.
          </p>
          <dl class="facts">
            <dt>Last published</dt>
            <dd>{{ s.lastPublishedAt ? (s.lastPublishedAt | date: 'MMM d, h:mm:ss a') : 'Not yet' }}</dd>
            <dt>Waiting changes</dt>
            <dd>
              @if (s.paused) {
                <span class="tag warn">Paused</span>
              } @else if (s.pendingChanges) {
                Yes — publishing in about {{ s.nextPublishInSeconds ?? 0 }} s
              } @else {
                None
              }
            </dd>
            <dt>GitHub</dt>
            <dd>
              @if (!s.gitEnabled) {
                Not connected — the data file is written locally only.
              } @else if (s.pendingPush) {
                <span class="tag warn">Waiting to push</span> (no internet? It retries by itself.)
              } @else {
                Up to date {{ s.lastPushedAt ? '· ' + (s.lastPushedAt | date: 'h:mm:ss a') : '' }}
              }
            </dd>
            <dt>Data file folder</dt>
            <dd class="path">{{ s.snapshotDir }}</dd>
          </dl>
          @if (s.lastError; as e) {
            <p class="error">{{ e }}</p>
          }
          <div class="row">
            <button type="button" class="btn-primary" (click)="now()" [disabled]="busy()">Publish now</button>
            <button type="button" (click)="pause(!s.paused)" [disabled]="busy()">
              {{ s.paused ? 'Resume automatic publishing' : 'Pause automatic publishing' }}
            </button>
          </div>
          <p class="muted small">
            Changes are published automatically about a minute after the last change, so several results go out
            together. Pause while you fix several things at once.
          </p>
        </section>
        <section class="card stack" aria-labelledby="det">
          <h2 id="det">Tournament details on the website</h2>
          <label for="tn">Name</label>
          <input id="tn" type="text" [ngModel]="name()" (ngModelChange)="name.set($event)" />
          <div class="date-pair">
            <div>
              <label for="td">Start date</label>
              <input id="td" type="date" [ngModel]="startDate()" (ngModelChange)="startDate.set($event)" />
            </div>
            <div>
              <label for="te">End date</label>
              <input id="te" type="date" [ngModel]="endDate()" (ngModelChange)="endDate.set($event)" [min]="startDate()" />
            </div>
          </div>
          <label for="tv">Venue</label>
          <input id="tv" type="text" [ngModel]="venue()" (ngModelChange)="venue.set($event)" placeholder="e.g. Howard County Badminton Center" />
          <p class="muted small">Changing the dates re-checks ages. Event days outside the new dates are cleared (they count as the first day).</p>
          <div class="row">
            <button type="button" (click)="saveDetails()" [disabled]="busy()">Save details</button>
            @if (detailsSaved()) {
              <span class="muted small">Saved — published with the next update.</span>
            }
          </div>
        </section>
        <section class="card stack" aria-labelledby="chk">
          <h2 id="chk">Check what is published</h2>
          <p class="muted">Only names, clubs, draws, results, courts and standings are published — never emails,
            phone numbers, birth dates, seeds or skill levels.</p>
          <a [href]="'/api/tournaments/' + tid() + '/snapshot'" target="_blank" rel="noopener">Open the data file the website receives</a>
          <a [href]="localSite()" target="_blank" rel="noopener">Open the local copy of the public site</a>
        </section>
      </div>
    }
  `,
  styles: `
    h2 { font-size: 19px; margin: 0; }
    .facts { display: grid; grid-template-columns: max-content 1fr; gap: 6px 16px; margin: 0; }
    dt { font-weight: 600; color: var(--ink-2); }
    dd { margin: 0; }
    .path { word-break: break-all; font-size: 13px; }
    .small { font-size: 12px; }
    .shown-box { font-weight: 600; }
    .hide-btn { align-self: flex-start; }
  `,
})
export class PublishPage {
  private readonly api = inject(PlayApi);
  readonly id = input.required<string>();
  protected readonly status = signal<PublishStatus | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly busy = signal(false);
  private readonly tournaments = inject(TournamentApi);
  protected readonly name = signal('');
  protected readonly startDate = signal('');
  protected readonly endDate = signal('');
  protected readonly venue = signal('');
  protected readonly detailsSaved = signal(false);
  /** Whether this tournament is listed on the public website. */
  protected readonly shown = signal(false);

  constructor() {
    effect(() => this.load());
    effect(() => {
      this.tournaments.get(this.tid()).subscribe({
        next: (t) => {
          this.name.set(t.name);
          this.startDate.set(t.startDate);
          this.endDate.set(t.endDate);
          this.venue.set(t.venue);
          this.shown.set(t.showOnWebsite);
        },
      });
    });
    const timer = setInterval(() => this.load(), 5000);
    inject(DestroyRef).onDestroy(() => clearInterval(timer));
  }

  protected tid(): number {
    return Number(this.id());
  }

  /** The laptop's copy of the public site (live data, every tournament), on this tournament. */
  protected localSite(): string {
    return siteUrl(`?t=${this.tid()}`);
  }

  private load(): void {
    this.api.publishStatus().subscribe({
      next: (s) => this.status.set(s),
      error: (e: unknown) => this.error.set(errorMessage(e)),
    });
  }

  private apply(obs: ReturnType<PlayApi['publishStatus']>): void {
    this.busy.set(true);
    obs.subscribe({
      next: (s) => {
        this.status.set(s);
        this.busy.set(false);
        this.error.set(null);
      },
      error: (e: unknown) => {
        this.error.set(errorMessage(e));
        this.busy.set(false);
      },
    });
  }

  protected now(): void {
    this.apply(this.api.publishNow());
  }
  protected pause(paused: boolean): void {
    this.apply(this.api.setPaused(paused));
  }
  protected saveDetails(): void {
    this.busy.set(true);
    this.tournaments.update(this.tid(), {
        name: this.name(),
        startDate: this.startDate(),
        endDate: this.endDate() || this.startDate(),
        venue: this.venue(),
      }).subscribe({
      next: () => {
        this.busy.set(false);
        this.detailsSaved.set(true);
        this.error.set(null);
      },
      error: (e: unknown) => {
        this.busy.set(false);
        this.error.set(errorMessage(e));
      },
    });
  }

  /** Shows or hides this tournament on the website, then reloads the publish status. */
  protected setShown(show: boolean): void {
    this.busy.set(true);
    this.tournaments.setShowOnWebsite(this.tid(), show).subscribe({
      next: (t) => {
        this.shown.set(t.showOnWebsite);
        this.busy.set(false);
        this.error.set(null);
        this.load();
      },
      error: (e: unknown) => {
        this.busy.set(false);
        this.error.set(errorMessage(e));
      },
    });
  }
}
