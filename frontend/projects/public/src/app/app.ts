import { Component, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { filter } from 'rxjs';
import { SnapshotStore } from './data/snapshot-store';

@Component({
  imports: [RouterOutlet, RouterLink, RouterLinkActive, DatePipe],
  selector: 'app-root',
  styleUrl: './app.css',
  templateUrl: './app.html',
})
export class App {
  protected readonly store = inject(SnapshotStore);
  private readonly router = inject(Router);
  protected readonly name = computed(() => this.store.data()?.tournament.name ?? 'Badminton Tournament');
  protected readonly tournaments = computed(() => this.store.index()?.tournaments ?? []);
  /** The venue court screen fills the whole display: no site header. */
  protected readonly screenMode = signal(false);

  constructor() {
    // The chosen tournament lives in the address (?t=<id>) so shared links open the same tournament.
    this.router.events.pipe(filter((e) => e instanceof NavigationEnd)).subscribe(() => {
      this.screenMode.set(this.router.url.startsWith('/screen'));
      const t = Number(this.router.parseUrl(this.router.url).queryParams['t']);
      this.store.select(Number.isInteger(t) && t > 0 ? t : null);
    });
    // Quietly checks for newly published results; the header shows when they were published.
    this.store.start();
  }

  /** Switches tournament and stays on the same page (Live, Draws, Entries or Find a player). */
  protected pickTournament(id: string): void {
    const tree = this.router.parseUrl(this.router.url);
    tree.queryParams = { ...tree.queryParams, t: id };
    void this.router.navigateByUrl(tree);
  }
}
