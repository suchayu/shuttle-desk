import { Component, computed, effect, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { Observable } from 'rxjs';
import {
  AGE_GROUPS,
  CustomEventInput,
  Discipline,
  EventChange,
  EventsPage as EventsData,
  EventView,
  Gender,
  ageGroupLabel,
  dateRangeLabel,
  dayLabel,
  daysBetween,
} from 'shared';
import { TournamentApi } from '../api/tournament-api';
import { errorMessage } from '../api/error-message';
import { TournamentEditForm } from '../tournaments/tournament-edit-form';

/** The custom-event form, before it is sent. Number boxes give a number, or '' / null when empty (no limit). */
interface CustomDraft {
  name: string;
  discipline: Discipline;
  /** 'Both' = open to men and women / boys and girls (no gender); '' only for mixed doubles. */
  gender: Gender | 'Both' | '';
  minAge: string | number | null;
  underAge: string | number | null;
  maxEntries: string | number | null;
  playDate: string;
}

const emptyDraft = (): CustomDraft => ({
  name: '',
  discipline: 'Singles',
  gender: 'Male',
  minAge: '',
  underAge: '',
  maxEntries: '',
  playDate: '',
});

function ageOrNull(s: string | number | null | undefined): number | null {
  if (s === null || s === undefined || String(s).trim() === '') return null;
  return Number(s);
}

/** Pick and edit the tournament's events until its start date: standard events, custom events, days, limits. */
@Component({
  selector: 'app-events-page',
  imports: [FormsModule, RouterLink, TournamentEditForm],
  templateUrl: './events-page.html',
  styleUrl: './events-page.css',
})
export class EventsPage {
  private readonly api = inject(TournamentApi);
  readonly id = input.required<string>();

  protected readonly page = signal<EventsData | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly busy = signal(false);
  protected readonly draft = signal<CustomDraft>(emptyDraft());
  protected readonly dayLabel = dayLabel;
  protected readonly editingDates = signal(false);
  /** Shown next to the custom-event form, so the admin sees it without scrolling up. */
  protected readonly customError = signal<string | null>(null);
  protected readonly customAdded = signal<string | null>(null);

  protected readonly days = computed(() => {
    const t = this.page()?.tournament;
    return t ? daysBetween(t.startDate, t.endDate) : [];
  });
  protected readonly multiDay = computed(() => this.days().length > 1);
  protected readonly range = computed(() => {
    const t = this.page()?.tournament;
    return t ? dateRangeLabel(t.startDate, t.endDate) : '';
  });

  protected readonly groups = computed(() => {
    const events = this.page()?.events ?? [];
    return AGE_GROUPS.map((ageGroup) => ({
      ageGroup,
      label: ageGroupLabel(ageGroup),
      events: events.filter((e) => e.ageGroup === ageGroup),
    })).filter((g) => g.events.length > 0);
  });

  /** How many events are played on each day (events without a day count as the first day). */
  protected readonly perDay = computed(() => {
    const events = this.page()?.events ?? [];
    const first = this.days()[0];
    return this.days().map((d) => ({ day: d, count: events.filter((e) => (e.playDate ?? first) === d).length }));
  });

  constructor() {
    effect(() => this.load());
  }

  private load(): void {
    this.api.eventsPage(this.tid()).subscribe({
      next: (p) => this.page.set(p),
      error: (err: unknown) => this.error.set(errorMessage(err)),
    });
  }

  /** New dates can change the days, which events are editable and the ages: reload the page. */
  protected datesSaved(): void {
    this.editingDates.set(false);
    this.load();
  }

  protected tid(): number {
    return Number(this.id());
  }

  protected canEdit(e: EventView): boolean {
    return !!this.page()?.editable && !e.drawLocked;
  }

  private run(obs: Observable<EventsData>, after?: () => void): void {
    this.busy.set(true);
    obs.subscribe({
      next: (p) => {
        this.page.set(p);
        this.error.set(null);
        this.busy.set(false);
        after?.();
      },
      error: (err: unknown) => {
        this.error.set(errorMessage(err));
        this.busy.set(false);
        // Show the saved values again in the boxes the admin changed.
        const current = this.page();
        if (current) this.page.set({ ...current, events: [...current.events] });
      },
    });
  }

  private change(e: EventView, patch: Partial<EventChange>): void {
    const base: EventChange = { maxEntries: e.maxEntries, playDate: e.playDate };
    if (e.custom) Object.assign(base, { name: e.name, minAge: e.minAge, underAge: e.underAge });
    this.run(this.api.updateEvent(e.id, { ...base, ...patch }));
  }

  protected setDay(e: EventView, day: string): void {
    this.change(e, { playDate: day === '' ? null : day });
  }

  protected setLimit(e: EventView, value: string | number): void {
    const n = Number(value);
    if (!Number.isFinite(n) || n === e.maxEntries) return;
    this.change(e, { maxEntries: n });
  }

  protected setName(e: EventView, value: string): void {
    if (value.trim() === e.name) return;
    this.change(e, { name: value });
  }

  protected setAge(e: EventView, which: 'minAge' | 'underAge', value: string | number | null): void {
    const v = ageOrNull(value);
    if (v === e[which]) return;
    this.change(e, { [which]: v });
  }

  protected remove(e: EventView): void {
    if (e.entries > 0) {
      const ok = confirm(
        `${e.name} has ${e.entries} ${e.entries === 1 ? 'entry' : 'entries'}. Removing the event deletes them. ` +
          'If you import the registrations again they will show as "Event not offered". Remove it?',
      );
      if (!ok) return;
    }
    this.run(this.api.removeEvent(e.id, e.entries > 0));
  }

  protected addStandard(code: string): void {
    this.run(this.api.addStandardEvent(this.tid(), code));
  }

  protected updateDraft(patch: Partial<CustomDraft>): void {
    this.draft.update((d) => {
      const next = { ...d, ...patch };
      if (patch.discipline === 'Mixed') next.gender = '';
      else if (patch.discipline && next.gender === '') next.gender = 'Male';
      return next;
    });
  }

  protected addCustom(): void {
    const d = this.draft();
    const input: CustomEventInput = {
      name: d.name.trim(),
      discipline: d.discipline,
      gender: d.discipline === 'Mixed' || d.gender === '' || d.gender === 'Both' ? null : d.gender,
      minAge: ageOrNull(d.minAge),
      underAge: ageOrNull(d.underAge),
      maxEntries: ageOrNull(d.maxEntries) ?? (d.discipline === 'Singles' ? 64 : 32),
      playDate: d.playDate === '' ? null : d.playDate,
    };
    if (input.name === '') {
      this.customError.set('Give the custom event a name.');
      return;
    }
    this.busy.set(true);
    this.api.addCustomEvent(this.tid(), input).subscribe({
      next: (p) => {
        this.page.set(p);
        this.busy.set(false);
        this.customError.set(null);
        this.customAdded.set(input.name);
        this.draft.set(emptyDraft());
      },
      error: (err: unknown) => {
        this.busy.set(false);
        this.customAdded.set(null);
        this.customError.set(errorMessage(err));
      },
    });
  }
}
