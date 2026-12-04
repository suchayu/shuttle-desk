import { Component, computed, effect, inject, input, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { ImportView, Issue, PublishStatus } from 'shared';
import { TournamentApi } from '../api/tournament-api';
import { PlayApi } from '../api/play-api';
import { errorMessage } from '../api/error-message';

type Filter = 'open' | 'resolved';

const SEVERITY_LABEL = { MustFix: 'MUST FIX', Check: 'CHECK', Auto: 'AUTO-FIXED' } as const;

@Component({
  selector: 'app-import-page',
  imports: [DatePipe, RouterLink],
  templateUrl: './import-page.html',
  styleUrl: './import-page.css',
})
export class ImportPage {
  private readonly api = inject(TournamentApi);
  private readonly play = inject(PlayApi);
  readonly id = input.required<string>();

  protected readonly view = signal<ImportView | null>(null);
  protected readonly eventCount = signal(0);
  protected readonly published = signal<PublishStatus | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly uploading = signal(false);
  protected readonly dragging = signal(false);
  protected readonly busyKey = signal<string | null>(null);
  protected readonly publishing = signal(false);
  protected readonly filter = signal<Filter>('open');
  protected readonly severityLabel = SEVERITY_LABEL;

  /** Decided or fixed automatically: both appear under "Resolved", as in the prototype. */
  private readonly isResolved = (i: Issue) => i.resolution !== null || i.severity === 'Auto';

  protected readonly counts = computed(() => {
    const issues = this.view()?.issues ?? [];
    return {
      open: issues.filter((i) => i.open).length,
      resolved: issues.filter(this.isResolved).length,
      mustFix: issues.filter((i) => i.open && i.severity === 'MustFix').length,
    };
  });

  protected readonly shown = computed(() => {
    const issues = this.view()?.issues ?? [];
    const order = { MustFix: 0, Check: 1, Auto: 2 };
    return issues
      .filter((i) => (this.filter() === 'open' ? i.open : this.isResolved(i)))
      .sort((a, b) => order[a.severity] - order[b.severity]);
  });

  constructor() {
    effect(() => {
      this.api.importView(this.tid()).subscribe({
        next: (v) => this.view.set(v),
        error: (err: unknown) => this.error.set(errorMessage(err)),
      });
      this.loadEvents();
    });
  }

  private tid(): number {
    return Number(this.id());
  }

  private loadEvents(): void {
    this.api.entries(this.tid()).subscribe({
      next: (es) => this.eventCount.set(es.filter((e) => e.entries.some((x) => !x.hidden)).length),
    });
  }

  protected onDrop(event: DragEvent): void {
    event.preventDefault();
    this.dragging.set(false);
    const file = event.dataTransfer?.files?.[0];
    if (file) void this.send(file);
  }

  protected onPick(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (file) void this.send(file).then(() => (input.value = ''));
  }

  private async send(file: File): Promise<void> {
    this.uploading.set(true);
    this.error.set(null);
    const text = await file.text();
    this.api.importCsv(this.tid(), file.name, text).subscribe({
      next: (v) => {
        this.view.set(v);
        this.filter.set('open');
        this.uploading.set(false);
        this.loadEvents();
      },
      error: (err: unknown) => {
        this.error.set(errorMessage(err));
        this.uploading.set(false);
      },
    });
  }

  protected decide(issue: Issue, action: string): void {
    this.busyKey.set(issue.key);
    this.api.decide(this.tid(), issue.key, action).subscribe({
      next: (v) => this.done(v),
      error: (err: unknown) => this.fail(err),
    });
  }

  protected undo(issue: Issue): void {
    this.busyKey.set(issue.key);
    this.api.undo(this.tid(), issue.key).subscribe({
      next: (v) => this.done(v),
      error: (err: unknown) => this.fail(err),
    });
  }

  protected publishNow(): void {
    this.publishing.set(true);
    this.play.publishNow().subscribe({
      next: (s) => {
        this.published.set(s);
        this.publishing.set(false);
      },
      error: (err: unknown) => {
        this.error.set(errorMessage(err));
        this.publishing.set(false);
      },
    });
  }

  private done(v: ImportView): void {
    this.view.set(v);
    this.error.set(null);
    this.busyKey.set(null);
    this.loadEvents();
  }

  private fail(err: unknown): void {
    this.error.set(errorMessage(err));
    this.busyKey.set(null);
  }
}
