import { Component, DestroyRef, computed, effect, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { filter } from 'rxjs';
import { PublishStatus, Tournament } from 'shared';
import { TournamentApi } from './api/tournament-api';
import { PlayApi } from './api/play-api';

/** Where "View public site" goes. Locally the public dev server; on GitHub Pages, your site address. */
export const PUBLIC_SITE_URL = 'http://localhost:4300';

/** The admin header from the prototype: ADMIN badge, menu for the open tournament, publish status. */
@Component({
  imports: [RouterOutlet, RouterLink, RouterLinkActive, DatePipe],
  selector: 'app-root',
  styleUrl: './app.css',
  templateUrl: './app.html',
})
export class App {
  private readonly router = inject(Router);
  private readonly tournaments = inject(TournamentApi);
  private readonly play = inject(PlayApi);

  protected readonly publicSite = PUBLIC_SITE_URL;

  /**
   * The venue court screen, served by the laptop's backend with live data (/site/). In development the admin
   * runs on :4200 and the backend on :8080.
   */
  protected courtScreen(tid: number): string {
    const base = location.port === '4200' ? `${location.protocol}//${location.hostname}:8080` : '';
    return `${base}/site/#/screen?t=${tid}`;
  }
  protected readonly tid = signal<number | null>(null);
  protected readonly tournament = signal<Tournament | null>(null);
  protected readonly publish = signal<PublishStatus | null>(null);

  protected readonly links = [
    { path: 'events', label: 'Events' },
    { path: 'import', label: 'Import & fix' },
    { path: 'draws', label: 'Seeding & byes' },
    { path: 'edit', label: 'Edit draw' },
    { path: 'desk', label: 'Scoring desk' },
    { path: 'announcements', label: 'Announcements' },
  ];

  protected readonly status = computed(() => {
    const s = this.publish();
    if (!s) return { text: 'Saved on this laptop', warn: false };
    const id = this.tid();
    if (id !== null && !(s.shownTournamentIds ?? []).includes(id)) {
      return { text: 'Saved on this laptop · not on the website', warn: true };
    }
    if (s.paused) return { text: 'Saved on this laptop · publishing paused', warn: true };
    if (s.pendingPush) return { text: 'Saved on this laptop · waiting to push', warn: true };
    if (s.pendingChanges) return { text: 'Saved on this laptop · publishing soon', warn: false };
    return { text: 'Saved on this laptop · published', warn: false, at: s.lastPublishedAt };
  });

  constructor() {
    this.router.events.pipe(filter((e) => e instanceof NavigationEnd)).subscribe(() => {
      const m = this.router.url.match(/^\/tournaments\/(\d+)/);
      this.tid.set(m ? Number(m[1]) : null);
    });
    effect(() => {
      const id = this.tid();
      if (id === null) {
        this.tournament.set(null);
        return;
      }
      if (this.tournament()?.id === id) return;
      this.tournaments.get(id).subscribe({ next: (t) => this.tournament.set(t), error: () => this.tournament.set(null) });
    });
    this.loadStatus();
    const timer = setInterval(() => this.loadStatus(), 10000);
    inject(DestroyRef).onDestroy(() => clearInterval(timer));
  }

  private loadStatus(): void {
    this.play.publishStatus().subscribe({ next: (s) => this.publish.set(s), error: () => this.publish.set(null) });
  }
}
