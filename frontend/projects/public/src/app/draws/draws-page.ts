import { Component, computed, inject, input, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { NgTemplateOutlet } from '@angular/common';
import { DrawSheets, scoreText } from 'shared';
import { SnapshotStore } from '../data/snapshot-store';
import { PublicMatch } from '../data/snapshot';

const FLIGHTS = ['A', 'B', 'C', 'D'] as const;

/** Remembered per visitor; bracket sheets (like the Excel brackets) are the default. */
const VIEW_KEY = 'drawView';
type DrawView = 'sheet' | 'list';

function savedView(): DrawView {
  try {
    return localStorage.getItem(VIEW_KEY) === 'list' ? 'list' : 'sheet';
  } catch {
    return 'sheet';
  }
}

@Component({
  selector: 'app-public-draws-page',
  imports: [RouterLink, NgTemplateOutlet, DrawSheets],
  templateUrl: './draws-page.html',
  styleUrl: './draws-page.css',
})
export class PublicDrawsPage {
  private readonly store = inject(SnapshotStore);
  private readonly router = inject(Router);
  readonly code = input<string>();

  protected readonly flightFilter = signal<string>('all');
  protected readonly view = signal<DrawView>(savedView());
  protected readonly score = scoreText;

  protected readonly events = computed(() => this.store.data()?.events ?? []);
  protected readonly event = computed(() => {
    const es = this.events();
    const c = this.code();
    return es.find((e) => e.code === c) ?? es.find((e) => e.matches.length > 0) ?? es[0] ?? null;
  });

  protected readonly r1 = computed(() => this.byStage('R1', 1));
  protected readonly a2 = computed(() => this.byStage('A', 2));
  protected readonly c2 = computed(() => this.byStage('C', 2));
  protected readonly flights = computed(() =>
    FLIGHTS.filter((f) => this.flightFilter() === 'all' || this.flightFilter() === f).map((f) => {
      const ms = (this.event()?.matches ?? []).filter((m) => m.stage === f && m.round >= 3 && m.status !== 'Void');
      const champ = this.event()?.flights.find((x) => x.flight === f);
      return {
        flight: f,
        matches: ms.sort((x, y) => x.round - y.round || x.position - y.position),
        champion: champ?.champion ?? null,
        third: champ?.third ?? null,
        hasThird: ms.some((m) => m.label.endsWith('3rd place')),
      };
    }),
  );
  protected readonly rounds = computed(() => {
    const ms = (this.event()?.matches ?? []).filter((m) => m.stage === 'RR');
    const rounds = [...new Set(ms.map((m) => m.round))].sort((a, b) => a - b);
    return rounds.map((r) => ({ round: r, matches: ms.filter((m) => m.round === r) }));
  });
  protected readonly flightTabs = ['all', ...FLIGHTS];
  protected readonly flightSub: Record<string, string> = {
    A: 'Won rounds 1 and 2',
    B: 'Won round 1, lost round 2',
    C: 'Lost round 1, won round 2',
    D: 'Lost rounds 1 and 2',
  };

  protected club(m: PublicMatch, side: 'a' | 'b'): string {
    return (side === 'a' ? m.a : m.b)?.clubs ?? '';
  }

  private byStage(stage: string, round: number): PublicMatch[] {
    return (this.event()?.matches ?? [])
      .filter((m) => m.stage === stage && m.round === round)
      .sort((a, b) => a.position - b.position);
  }

  protected choose(code: string): void {
    this.router.navigate(['/draws', code], { queryParamsHandling: 'preserve' });
  }

  protected name(m: PublicMatch, side: 'a' | 'b'): string {
    const s = side === 'a' ? m.a : m.b;
    return s ? s.names : side === 'a' ? m.aNote || 'To be decided' : m.bNote || 'To be decided';
  }

  protected status(m: PublicMatch): string {
    if (m.status === 'Done') return m.walkover ? 'Walkover' : 'Final';
    if (m.status === 'OnCourt') return `On court ${m.court}`;
    if (m.status === 'Bye') return 'Bye';
    if (m.status === 'Ready') return 'Next';
    return '';
  }

  protected setView(v: DrawView): void {
    this.view.set(v);
    try {
      localStorage.setItem(VIEW_KEY, v);
    } catch {
      // Private browsing: the choice just isn't remembered.
    }
  }
}
