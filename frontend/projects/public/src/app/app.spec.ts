import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Router, provideRouter, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { routes } from './app.routes';
import { App } from './app';
import { SnapshotStore } from './data/snapshot-store';
import { sample } from './data/sample';
import { eventTag, indexPlayers } from './player/player-page';
import { TournamentIndex, moveNote } from './data/snapshot';
import { pm } from './data/sample';

describe('Public site', () => {
  let harness: RouterTestingHarness;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter(routes, withComponentInputBinding())],
    }).compileComponents();
    TestBed.inject(SnapshotStore).data.set(sample());
    localStorage.removeItem('drawView');
    harness = await RouterTestingHarness.create();
  });

  function text(): string {
    return harness.routeNativeElement?.textContent ?? '';
  }

  it('live page shows the court, the latest result and which flight the loser moves to', async () => {
    await harness.navigateByUrl('/');
    expect(text()).toContain('Court 1');
    expect(text()).toContain('Wei Chen');
    expect(text()).toContain('Rahul Kim beat Paul Nair');
    expect(text()).toContain('Paul Nair to Flight C');
    expect(text()).not.toMatch(/\d+–\d+.*ON COURT/); // no running score on court cards
  });

  it('live page matches the prototype: date · venue, "N ahead", status dots and format pills', async () => {
    await harness.navigateByUrl('/');
    const el = harness.routeNativeElement!;
    expect(el.querySelector('.date')?.textContent).toContain('Howard County Badminton Center');
    const ahead = Array.from(el.querySelectorAll('.ahead')).map((a) => a.textContent?.trim());
    expect(ahead).toEqual(['Next', '1 ahead']);
    const ms = Array.from(el.querySelectorAll('.ev')).find((li) => li.textContent?.includes("Men's Singles"))!;
    expect(ms.querySelector('.dot')?.classList).toContain('live');
    expect(ms.querySelector('.fmt')?.classList).toContain('flights');
    const ws = Array.from(el.querySelectorAll('.ev')).find((li) => li.textContent?.includes("Women's Singles"))!;
    expect(ws.querySelector('.fmt')?.classList).toContain('rr');
  });

  it('flights draw page opens on the bracket sheets, and the list view shows rounds 1 and 2', async () => {
    await harness.navigateByUrl('/draws/MS');
    const el = harness.routeNativeElement!;
    const btn = (t: string) => Array.from(el.querySelectorAll('button')).find((b) => b.textContent?.includes(t))!;
    expect(btn('Bracket sheets').getAttribute('aria-pressed')).toBe('true');
    expect(el.querySelector('lib-bracket-sheet')).not.toBeNull();
    expect(text()).toContain('Flight A');
    expect(text()).not.toMatch(/seed/i);
    btn('Flight B').click();
    harness.detectChanges();
    await harness.fixture.whenStable();
    expect(text()).toContain('Lost in A round 2');
    // Places still to be decided are blank lines on the sheet, never "Loser of A2-1".
    expect(text()).not.toMatch(/Winner of|Loser of/);
    btn('List').click();
    harness.detectChanges();
    await harness.fixture.whenStable();
    expect(localStorage.getItem('drawView')).toBe('list');
    expect(text()).toContain('Rounds 1 and 2');
    expect(text()).toContain('On court 1');
    expect(text()).toContain('To be decided');
    expect(text()).not.toMatch(/Winner of|Loser of/);
  });

  it('the Switch event dropdown keeps the current event when the data refreshes', async () => {
    await harness.navigateByUrl('/draws/WS');
    const select = () => harness.routeNativeElement!.querySelector<HTMLSelectElement>('#ev')!;
    expect(select().value).toBe('WS');
    // A refresh replaces the whole data object, like the 30-second reload does.
    TestBed.inject(SnapshotStore).data.set(sample());
    harness.detectChanges();
    await harness.fixture.whenStable();
    expect(select().value).toBe('WS');
    expect(select().selectedOptions[0].textContent).toContain("Women's Singles");
  });

  it('court screen: full screen, every court, and a new call fills the screen', async () => {
    await harness.navigateByUrl('/screen');
    const el = harness.routeNativeElement!;
    const root = harness.fixture.nativeElement as HTMLElement;
    expect(root.querySelector('header.topbar')).toBeNull(); // no site header on the TV
    expect(el.querySelectorAll('article.court').length).toBe(2);
    expect(el.querySelector('.court.free')?.textContent).toContain('Free');
    // The match already on court when the screen opened is not announced.
    expect(el.querySelector('.announce')).toBeNull();
    // A new call on court 2 (and court 1 out of action).
    const store = TestBed.inject(SnapshotStore);
    const data = sample();
    const called = { ...data.courts[0].match!, id: 99, a: { names: 'New Player', clubs: 'CBA' }, calledAt: '2026-05-16T15:40:00Z' };
    store.data.set({ ...data, screen: { announceSeconds: 30 }, courts: [{ court: 1, off: true, match: null }, { court: 2, match: called }] });
    harness.detectChanges();
    await harness.fixture.whenStable();
    expect(el.querySelector('.announce')?.textContent).toContain('Now on Court 2');
    expect(el.querySelector('.announce')?.textContent).toContain('New Player');
    expect(el.querySelector('.court.off')?.textContent).toContain('Not in use');
    expect(el.textContent).not.toMatch(/seed/i);
  });

  it('court screen: "Turn on sound" when calls are spoken; names hidden for a player who opted out', async () => {
    await harness.navigateByUrl('/screen');
    const el = harness.routeNativeElement!;
    const store = TestBed.inject(SnapshotStore);
    const data = sample();
    const m = { ...data.courts[0].match!, id: 77, calledAt: '2026-05-16T15:45:00Z' };
    store.data.set({
      ...data,
      courts: [{ court: 1, match: m }],
      speech: {
        speak: true,
        twice: true,
        chime: 'tring',
        calls: { '77': { hideNames: true, segments: [{ text: 'Court 1.', say: 'Court 1.' }] } },
      },
    });
    harness.detectChanges();
    await harness.fixture.whenStable();
    const sound = el.querySelector('button.sound') as HTMLButtonElement;
    expect(sound?.textContent).toContain('Turn on sound');
    expect(el.querySelector('.announce')?.textContent).toContain('Players, please go to the court');
    expect(el.querySelector('.court')?.textContent).toContain('Players called');
    expect(el.querySelector('.court')?.textContent).not.toContain(m.a!.names);
    sound.click();
    harness.detectChanges();
    expect(el.querySelector('button.sound')).toBeNull();
  });

  it('round robin page ranks by total points scored', async () => {
    await harness.navigateByUrl('/draws/WS');
    const rows = harness.routeNativeElement!.querySelectorAll('tbody tr');
    expect(rows[0].textContent).toContain('Grace Nguyen');
    expect(rows[0].textContent).toContain('30');
  });

  it('entries page lists entries in order and marks partner requests, without levels', async () => {
    await harness.navigateByUrl('/entries');
    expect(text()).toContain('Olivia Lopez');
    expect(text()).toContain('Looking for a partner');
    expect(text().toLowerCase()).not.toContain('pts');
    expect(text().toLowerCase()).not.toContain('seed');
  });

  it('a draw that is not made yet says so', async () => {
    await harness.navigateByUrl('/draws/WD');
    expect(text()).toContain('has not been made yet');
  });
});

describe('player index', () => {
  it('finds every player, including doubles partners, with their matches', () => {
    const players = indexPlayers(sample());
    const emily = players.find((p) => p.name === 'Emily Carter');
    expect(emily?.events[0].partner).toBe('Megan Hoang');
    expect(players.find((p) => p.name === 'Rahul Kim')?.matches.length).toBe(1);
  });

  it('tags each event with where the player stands', () => {
    expect(indexPlayers(sample()).find((p) => p.name === 'Rahul Kim')?.events[0].tag).toBe('Through to the next round');
    expect(eventTag(sample().events[0], 'Wei Chen')).toEqual({ tag: 'Flight A · Round 2', tone: 'live' });
    expect(eventTag(sample().events[0], 'Paul Nair')).toEqual({ tag: 'Moves to Flight C', tone: 'flight' });
    expect(eventTag(sample().events[1], 'Grace Nguyen')).toEqual({ tag: '1st in round robin', tone: 'rr' });
    expect(eventTag(sample().events[2], 'Olivia Lopez')).toEqual({ tag: 'Draw not made yet', tone: 'plain' });
  });

  it('returns nobody when nothing is published', () => {
    expect(indexPlayers(null)).toEqual([]);
  });
});

describe('moveNote', () => {
  it('says where round-2 losers go and is empty for later rounds', () => {
    expect(moveNote(pm({ stage: 'A', round: 2 }))).toBe('Paul Nair moves to Flight B');
    expect(moveNote(pm({ stage: 'C', round: 2, winner: 'B' }))).toBe('Rahul Kim moves to Flight D');
    expect(moveNote(pm({ stage: 'A', round: 3 }))).toBe('');
  });
});

describe('public header', () => {
  it('labels the time as when results were published, with no refresh countdown', async () => {
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter(routes)],
    }).compileComponents();
    const fixture = TestBed.createComponent(App);
    TestBed.inject(SnapshotStore).data.set(sample());
    fixture.detectChanges();
    await fixture.whenStable();
    const text = (fixture.nativeElement as HTMLElement).querySelector('.updated')?.textContent ?? '';
    expect(text.trim()).toMatch(/^Results as of \d{1,2}:\d{2} [AP]M$/);
    expect(text).not.toMatch(/refresh/i);
  });
});

const twoTournaments: TournamentIndex = {
  generatedAt: '2026-05-16T15:30:00Z',
  defaultId: 2,
  tournaments: [
    { id: 2, name: 'Red Cross Charity 2026', startDate: '2026-05-16', endDate: '2026-05-17', venue: '', when: 'today' },
    { id: 1, name: 'Spring Open 2025', startDate: '2025-04-12', endDate: '2025-04-12', venue: '', when: 'past' },
  ],
};

describe('SnapshotStore', () => {
  let store: SnapshotStore;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    store = TestBed.inject(SnapshotStore);
    http = TestBed.inject(HttpTestingController);
  });

  const index = () => http.expectOne((r) => r.url === 'data/tournaments.json');
  const tournament = (id: number) => http.expectOne((r) => r.url === `data/t/${id}.json`);

  it('opens on the default tournament when the address names none', () => {
    store.load();
    index().flush(twoTournaments);
    tournament(2).flush(sample());
    expect(store.selectedId()).toBe(2);
    expect(store.data()?.tournament.name).toBe('Red Cross Charity 2026');
    expect(store.when()).toBe('today');
  });

  it('loads the tournament named in the address, and switches straight away', () => {
    store.select(1);
    store.load();
    index().flush(twoTournaments);
    tournament(1).flush({ ...sample(), tournament: { name: 'Spring Open 2025', startDate: '2025-04-12', endDate: '2025-04-12' } });
    expect(store.when()).toBe('past');
    store.select(2);
    expect(store.data()).toBeNull(); // the old tournament's results are cleared at once
    tournament(2).flush(sample());
    expect(store.data()?.tournament.name).toBe('Red Cross Charity 2026');
  });

  it('falls back to the default when the address names a tournament that is not on the website', () => {
    store.select(99);
    store.load();
    index().flush(twoTournaments);
    tournament(2).flush(sample());
    expect(store.selectedId()).toBe(2);
  });

  it('keeps showing the last data when a reload fails', () => {
    store.load();
    index().flush(twoTournaments);
    tournament(2).flush(sample());
    store.load();
    index().flush('gone', { status: 404, statusText: 'Not Found' });
    expect(store.data()?.tournament.name).toBe('Red Cross Charity 2026');
    expect(store.error()).toBeNull();
  });

  it('explains when nothing has been published yet, or no tournament is switched on', () => {
    store.load();
    index().flush('gone', { status: 404, statusText: 'Not Found' });
    expect(store.error()).toContain('not published yet');
    store.load();
    index().flush({ generatedAt: '', defaultId: null, tournaments: [] });
    expect(store.error()).toContain('No tournaments are on the website yet');
  });
});

describe('tournament picker', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter(routes, withComponentInputBinding())],
    }).compileComponents();
  });

  it('lists the tournaments and switching keeps the visitor on the same page', async () => {
    const store = TestBed.inject(SnapshotStore);
    vi.spyOn(store, 'start').mockImplementation(() => undefined);
    store.index.set(twoTournaments);
    store.data.set(sample());
    const harness = await RouterTestingHarness.create('/draws/MS?t=2');
    const root = harness.fixture.nativeElement as HTMLElement;
    const appFixture = TestBed.createComponent(App);
    appFixture.detectChanges();
    await appFixture.whenStable();
    const select = (appFixture.nativeElement as HTMLElement).querySelector<HTMLSelectElement>('select[aria-label=Tournament]')!;
    expect(Array.from(select.options).map((o) => o.textContent?.trim())).toEqual([
      'Red Cross Charity 2026 · May 2026 (today)',
      'Spring Open 2025 · Apr 2025 (past)',
    ]);
    select.value = '1';
    select.dispatchEvent(new Event('change'));
    await harness.fixture.whenStable();
    expect(TestBed.inject(Router).url).toBe('/draws/MS?t=1');
    expect(root).toBeTruthy();
  });

  it('links keep the chosen tournament', async () => {
    const store = TestBed.inject(SnapshotStore);
    store.data.set(sample());
    const harness = await RouterTestingHarness.create('/?t=1');
    const link = harness.routeNativeElement!.querySelector<HTMLAnchorElement>('.ev a')!;
    expect(link.getAttribute('href')).toContain('t=1');
  });

  it('a past tournament shows final results instead of courts and Up next', async () => {
    const store = TestBed.inject(SnapshotStore);
    store.index.set(twoTournaments);
    store.select(1);
    store.data.set(sample());
    const harness = await RouterTestingHarness.create('/?t=1');
    const text = harness.routeNativeElement!.textContent ?? '';
    expect(text).toContain('This tournament has finished');
    expect(text).not.toContain('On court now');
    expect(text).not.toContain('Up next');
  });
});
