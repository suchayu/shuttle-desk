import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { EntryView, EventEntries } from 'shared';
import { EntriesPage, entryStatus } from './entries-page';

function entry(partial: Partial<EntryView>): EntryView {
  return {
    id: 1,
    names: 'Rahul Kim',
    clubs: 'CBA',
    partnerStatus: 'Singles',
    teamLevel: 8,
    regOrder: 1,
    hidden: false,
    withdrawn: false,
    waitList: false,
    seed: null,
    bye: false,
    ...partial,
  };
}

describe('entryStatus', () => {
  it('has no tag for a normal confirmed entry', () => {
    expect(entryStatus(entry({}))).toBeNull();
  });

  it('flags hidden entries before anything else', () => {
    expect(entryStatus(entry({ hidden: true, waitList: true }))?.text).toContain('Hidden');
  });

  it('labels wait list, unregistered and requested partners', () => {
    expect(entryStatus(entry({ waitList: true }))?.text).toBe('Wait list');
    expect(entryStatus(entry({ partnerStatus: 'Unregistered' }))?.text).toBe('Partner not registered');
    expect(entryStatus(entry({ partnerStatus: 'Requested' }))?.text).toBe('Looking for a partner');
  });
});

describe('EntriesPage', () => {
  let fixture: ComponentFixture<EntriesPage>;
  let http: HttpTestingController;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [EntriesPage],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    }).compileComponents();
    fixture = TestBed.createComponent(EntriesPage);
    fixture.componentRef.setInput('id', '1');
    http = TestBed.inject(HttpTestingController);
    fixture.detectChanges();
  });

  it('shows the chosen age group and counts only entries that will play', async () => {
    const events: EventEntries[] = [
      { eventId: 1, code: 'MS', name: "Open Men's Singles", ageGroup: 'Open', discipline: 'Singles', maxEntries: 64,
        locked: false, entries: [entry({}), entry({ id: 2, names: 'Paul Nair', hidden: true })] },
      { eventId: 2, code: 'BS13', name: 'U13 Boys Singles', ageGroup: 'U13', discipline: 'Singles', maxEntries: 64,
        locked: false, entries: [] },
    ];
    http.expectOne('/api/tournaments/1/entries').flush(events);
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelectorAll('section.event').length).toBe(1);
    expect(el.textContent).toContain('1 of 64 players');
    expect(el.textContent).not.toContain('U13 Boys Singles');
  });
});
