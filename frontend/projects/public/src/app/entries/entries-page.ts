import { Component, computed, inject, signal } from '@angular/core';
import { AGE_GROUPS, AgeGroup, ageGroupLabel } from 'shared';
import { SnapshotStore } from '../data/snapshot-store';
import { PublicEntry } from '../data/snapshot';

/** Registered entries in registration order. No levels or seeds are shown. */
@Component({
  selector: 'app-public-entries-page',
  template: `
    <h1>Registered entries</h1>
    <p class="muted intro">
      Listed in the order people registered. If your name is missing or misspelled, tell the tournament desk.
      Teams whose partner has not registered are listed after confirmed teams.
    </p>
    <div class="bar">
      <div class="tabs" role="group" aria-label="Age group">
        @for (g of groups(); track g.id) {
          <button type="button" [class.on]="group() === g.id" [attr.aria-pressed]="group() === g.id" (click)="picked.set(g.id)">
            {{ g.label }}
          </button>
        }
      </div>
      <div class="legend">
        <span><i class="sw ok"></i>Confirmed</span>
        <span><i class="sw un"></i>Partner not registered yet</span>
        <span><i class="sw rq"></i>Looking for a partner</span>
      </div>
    </div>
    <div class="grid">
      @for (e of events(); track e.code) {
        <section class="card ev" [attr.aria-label]="e.name">
          <div class="ev-head">
            <h2>{{ e.name }}</h2>
            <span class="muted small">{{ count(e.entries) }} {{ e.discipline === 'Singles' ? 'players' : 'teams' }}</span>
          </div>
          <ol class="list">
            @for (x of e.entries; track x.order) {
              <li class="entry">
                <span class="n">{{ x.order }}</span>
                <i class="bar-mark" [class]="'bar-mark ' + x.partner"></i>
                <span class="who">
                  <span class="name">{{ x.names }}</span>
                  <span class="small sub" [class]="'small sub ' + x.partner">{{ sub(x) }}</span>
                </span>
              </li>
            } @empty {
              <li class="empty">No entries yet.</li>
            }
          </ol>
        </section>
      }
    </div>
  `,
  styles: `
    .intro { max-width: 760px; }
    .bar { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 12px; margin: 20px 0; }
    .legend { display: flex; flex-wrap: wrap; gap: 14px; font-size: 13px; color: var(--ink-2); }
    .legend span { display: flex; align-items: center; gap: 6px; }
    .sw { width: 10px; height: 10px; border-radius: 3px; display: inline-block; }
    .sw.ok, .bar-mark.confirmed { background: #0b6e4f; }
    .sw.un, .bar-mark.unregistered { background: #c2410c; }
    .sw.rq, .bar-mark.requested { background: #1d4ed8; }
    .ev { overflow: hidden; align-self: start; }
    .ev-head { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; padding: 12px 16px; border-bottom: 1px solid #eef1ef; }
    .ev-head h2 { font-size: 17px; }
    .entry { display: flex; align-items: center; gap: 10px; padding: 8px 16px !important; }
    .n { width: 22px; text-align: right; font-size: 12px; color: var(--muted); }
    .bar-mark { width: 4px; align-self: stretch; border-radius: 2px; }
    .who { display: flex; flex-direction: column; min-width: 0; }
    .name { font-weight: 500; }
    .sub { color: var(--muted); }
    .sub.unregistered { color: var(--live-ink); font-weight: 600; }
    .sub.requested { color: var(--info-ink); font-weight: 600; }
  `,
})
export class PublicEntriesPage {
  private readonly store = inject(SnapshotStore);
  private readonly picked = signal<AgeGroup>('Open');
  /** The chosen age group, or the first one with events if the tournament does not offer it. */
  protected readonly group = computed(() => {
    const ids = this.groups().map((g) => g.id);
    return ids.includes(this.picked()) ? this.picked() : (ids[0] ?? 'Open');
  });
  /** Age groups that have events ("Other events" only when the tournament has custom events). */
  protected readonly groups = computed(() => {
    const events = this.store.data()?.events ?? [];
    return AGE_GROUPS.filter((g) => events.some((e) => e.ageGroup === g)).map((g) => ({ id: g, label: ageGroupLabel(g) }));
  });
  protected readonly events = computed(() =>
    (this.store.data()?.events ?? []).filter((e) => e.ageGroup === this.group()),
  );

  protected count(entries: PublicEntry[]): number {
    return entries.filter((e) => !e.waitList).length;
  }

  protected sub(x: PublicEntry): string {
    if (x.waitList) return 'Wait list';
    if (x.partner === 'unregistered') return `${x.clubs} · partner not registered yet`;
    if (x.partner === 'requested') return 'Looking for a partner';
    return x.clubs;
  }
}
