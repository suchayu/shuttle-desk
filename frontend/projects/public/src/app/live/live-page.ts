import { Component, computed, inject } from '@angular/core';
import { DatePipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { AGE_GROUPS, ageGroupLabel, dateRangeLabel, dayLabel, eventNameInGroup, scoreText } from 'shared';
import { SnapshotStore } from '../data/snapshot-store';
import { PublicEvent, loserOf, moveNote, winnerOf } from '../data/snapshot';

@Component({
  selector: 'app-live-page',
  imports: [DatePipe, RouterLink],
  templateUrl: './live-page.html',
  styleUrl: './live-page.css',
})
export class LivePage {
  protected readonly store = inject(SnapshotStore);
  protected readonly score = scoreText;
  protected readonly winnerOf = winnerOf;
  protected readonly loserOf = loserOf;
  protected readonly moveNote = moveNote;

  /** "16–17 May 2026" (older data files have only "date"). */
  protected range(t: { startDate?: string; endDate?: string; date?: string }): string {
    const start = t.startDate ?? t.date ?? '';
    return start ? dateRangeLabel(start, t.endDate ?? start) : '';
  }

  /** Multi-day tournaments: "Sun 17 May" next to each event. */
  protected dayOf(e: PublicEvent): string {
    const t = this.store.data()?.tournament;
    if (!t || !t.endDate || t.startDate === t.endDate) return '';
    return dayLabel(e.day ?? t.startDate).replace(/ \d{4}$/, '');
  }

  protected readonly groups = computed(() => {
    const events = this.store.data()?.events ?? [];
    return AGE_GROUPS.map((g) => ({ label: ageGroupLabel(g), events: events.filter((e) => e.ageGroup === g) })).filter(
      (g) => g.events.length > 0,
    );
  });

  protected count(e: PublicEvent): string {
    const n = e.entries.filter((x) => !x.waitList).length;
    return `${n} ${e.discipline === 'Singles' ? 'players' : 'teams'}`;
  }

  /** Dot colour: orange in progress, grey finished, hollow not started (prototype). */
  protected statusClass(e: PublicEvent): string {
    return e.status === 'In progress' ? 'live' : e.status === 'Finished' ? 'done' : 'waiting';
  }

  /** Pill colour by format: green flights, blue round robin. */
  protected formatClass(e: PublicEvent): string {
    return e.format === 'Flights' ? 'flights' : e.format === 'RoundRobin' ? 'rr' : 'none';
  }

  protected formatLabel(e: PublicEvent): string {
    if (e.format === 'Flights') return 'Flights';
    if (e.format === 'RoundRobin') return 'Round robin';
    const n = e.entries.filter((x) => !x.waitList).length;
    return n >= 8 ? 'Flights' : 'Round robin';
  }

  /** "Open Men's Singles" -> "Men's Singles" inside its age-group card; custom events keep their full name. */
  protected shortName(e: PublicEvent): string {
    return eventNameInGroup(e.name, e.ageGroup);
  }
}
