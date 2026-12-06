import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { Type } from '@angular/core';
import { DrawsPage } from '../draws/draws-page';
import { DeskPage } from '../desk/desk-page';
import { MatchCardsPage } from '../print/match-cards-page';
import { CARD_OFFSET_KEY, loadPrintOffset, offsetText, savePrintOffset } from '../print/print-offset';
import { EditDrawPage } from '../edit/edit-draw-page';
import { draw, match } from './test-data';
import { resultText } from './routing';
import { ScoreForm } from './score-form';

async function setup<T>(component: Type<T>, inputs: Record<string, string>) {
  await TestBed.configureTestingModule({
    imports: [component],
    providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
  }).compileComponents();
  const fixture: ComponentFixture<T> = TestBed.createComponent(component);
  Object.entries(inputs).forEach(([k, v]) => fixture.componentRef.setInput(k, v));
  const http = TestBed.inject(HttpTestingController);
  fixture.detectChanges();
  return { fixture, http, el: fixture.nativeElement as HTMLElement };
}

function type(input: HTMLInputElement, value: string): void {
  input.value = value;
  input.dispatchEvent(new Event('input'));
}

function button(el: HTMLElement, text: string): HTMLButtonElement {
  return Array.from(el.querySelectorAll('button')).find((b) => b.textContent?.includes(text)) as HTMLButtonElement;
}

describe('result routing text', () => {
  it('says where the winner and loser go, with names once the winner is known', () => {
    const m = match({ stage: 'A', round: 2, label: 'Flight A · Round 2' });
    expect(resultText(m, null)).toBe('Winner stays in Flight A, loser moves to Flight B.');
    expect(resultText(m, 'A')).toBe('Rahul Kim stays in Flight A. Paul Nair moves to Flight B.');
    expect(resultText(match({ stage: 'RR' }), 'A')).toContain('standings update');
  });

  it('real-wins routing: a round-1 bye does not count, so the loser may go to C (A round 2) or B (later)', () => {
    const a2 = match({ stage: 'A', round: 2, label: 'Flight A · Round 2', routeNote: 'Winner stays in A · Loser → Flight B (Flight C if it was their first real match)' });
    expect(resultText(a2, 'A')).toBe('Rahul Kim stays in Flight A. Paul Nair moves to Flight B (Flight C if this was their first real match).');
    const a3 = match({ stage: 'A', round: 3, label: 'Flight A · Semifinal', routeNote: 'Loser is out (Flight B if it was only their second real match)' });
    expect(resultText(a3, 'B')).toBe('Paul Nair goes through to the next round. Rahul Kim is out (moves to Flight B if they had a round-1 bye).');
  });

  it('explains the Flight A semi-finals and the third-place match (more than 16 entries)', () => {
    const semi = match({ stage: 'A', round: 4, label: 'Flight A · Semifinal', routeNote: 'Winner → Final · Loser → 3rd place match' });
    expect(resultText(semi, 'A')).toBe('Rahul Kim goes to the Flight A final. Paul Nair plays for 3rd place.');
    const third = match({ code: 'A-3RD', stage: 'A', round: 5, label: 'Flight A · 3rd place' });
    expect(resultText(third, 'B')).toBe('Paul Nair finishes 3rd in Flight A. Rahul Kim finishes 4th in Flight A.');
  });
});

describe('DrawsPage', () => {
  it('shows the seeding list with level points and locks the draw', async () => {
    const { fixture, http, el } = await setup(DrawsPage, { id: '1', eventId: '10' });
    http.expectOne('/api/tournaments/1/draws').flush([]);
    http.expectOne('/api/events/10/draw').flush(draw());
    await fixture.whenStable();
    expect(el.querySelector('.seed-list')?.textContent).toContain('8 pts');
    expect(el.querySelector('.pair')?.textContent).toContain('seed 1');
    expect(button(el, 'Print round 1 match cards').disabled).toBe(true);
    button(el, 'Lock draw & publish').click();
    http.expectOne({ method: 'POST', url: '/api/events/10/lock' }).flush(draw({ locked: true, matches: [match()] }));
    http.expectOne('/api/tournaments/1/draws').flush([]);
    await fixture.whenStable();
    expect(button(el, 'Bracket sheets').getAttribute('aria-pressed')).toBe('true');
    button(el, 'List').click();
    await fixture.whenStable();
    expect(el.textContent).toContain('Rahul Kim');
    expect(button(el, 'Print round 1 match cards').disabled).toBe(false);
    localStorage.removeItem('adminDrawView');
  });

  it('prints the bracket sheets: one flight or all, seeds only after a warning', async () => {
    localStorage.removeItem('adminDrawView');
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    const ask = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const { fixture, http, el } = await setup(DrawsPage, { id: '1', eventId: '10' });
    http.expectOne('/api/tournaments/1/draws').flush([]);
    const a2 = match({ id: 3, code: 'A2-1', stage: 'A', round: 2, a: null, b: null, status: 'Waiting' });
    http.expectOne('/api/events/10/draw').flush(draw({ locked: true, matches: [match(), a2] }));
    await fixture.whenStable();
    button(el, 'Print Flight A').click();
    expect(open).toHaveBeenCalledWith('/print/draw/1/10?flight=A', '_blank');
    button(el, 'Print all flights').click();
    expect(open).toHaveBeenLastCalledWith('/print/draw/1/10', '_blank');
    // With seeds: the admin is warned first; cancelling opens nothing.
    const seeds = el.querySelector<HTMLInputElement>('.seeds-opt input')!;
    seeds.click();
    await fixture.whenStable();
    button(el, 'Print all flights').click();
    expect(ask).toHaveBeenCalled();
    expect(open).toHaveBeenCalledTimes(2);
    ask.mockReturnValue(true);
    button(el, 'Print all flights').click();
    expect(open).toHaveBeenLastCalledWith('/print/draw/1/10?seeds=1', '_blank');
    open.mockRestore();
    ask.mockRestore();
  });

  it('seeding can be reordered by drag and drop; the dragged entry lands in place and the order is saved', async () => {
    const { fixture, http, el } = await setup(DrawsPage, { id: '1', eventId: '10' });
    http.expectOne('/api/tournaments/1/draws').flush([]);
    http.expectOne('/api/events/10/draw').flush(draw({
      entries: [
        { id: 1, names: 'Rahul Kim', clubs: 'CBA', teamLevel: 8, seed: 1, bye: true },
        { id: 2, names: 'Vikram Das', clubs: 'CBA', teamLevel: 7, seed: 2, bye: false },
        { id: 3, names: 'Wei Chen', clubs: 'COLUMBIA', teamLevel: 6, seed: 3, bye: false },
      ],
    }));
    await fixture.whenStable();
    const rows = el.querySelectorAll<HTMLLIElement>('.seed-list li');
    expect(rows[2].getAttribute('draggable')).toBe('true');
    rows[2].dispatchEvent(new Event('dragstart'));
    rows[0].dispatchEvent(new Event('dragover', { cancelable: true }));
    fixture.detectChanges();
    expect(rows[0].classList).toContain('drop-above');
    rows[0].dispatchEvent(new Event('drop', { cancelable: true }));
    const save = http.expectOne({ method: 'PUT', url: '/api/events/10/seeding' });
    expect(save.request.body).toEqual({ order: [3, 1, 2], byes: [1] });
    // Dropping a row on itself changes nothing.
    rows[1].dispatchEvent(new Event('dragstart'));
    rows[1].dispatchEvent(new Event('drop', { cancelable: true }));
    http.expectNone({ method: 'PUT', url: '/api/events/10/seeding' });
  });

  it('downloads the seeding of every event with entries as one CSV file', async () => {
    const created: Blob[] = [];
    URL.createObjectURL = vi.fn((b: Blob) => (created.push(b), 'blob:seeding'));
    URL.revokeObjectURL = vi.fn();
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    const { fixture, http, el } = await setup(DrawsPage, { id: '1' });
    const summary = (eventId: number, name: string, entries: number) => ({
      eventId, code: name, name, ageGroup: 'Open', discipline: 'Singles', entries, plannedFormat: 'Flights',
      locked: false, played: 0, total: 0,
    });
    http.expectOne('/api/tournaments/1/draws').flush([summary(10, "Open Men's Singles", 2), summary(11, 'Empty', 0)]);
    await fixture.whenStable();
    button(el, 'Download seeding (CSV)').click();
    http.expectOne('/api/events/10/draw').flush(draw());
    http.expectNone('/api/events/11/draw');
    await fixture.whenStable();
    expect(click).toHaveBeenCalledTimes(1);
    expect(created.length).toBe(1);
    const text = await created[0].text();
    expect(text).toContain("Open Men's Singles,Flights,No,1,,Rahul Kim,CBA,8");
    click.mockRestore();
  });

  it('cannot lock while the bye count is wrong', async () => {
    const { fixture, http, el } = await setup(DrawsPage, { id: '1', eventId: '10' });
    http.expectOne('/api/tournaments/1/draws').flush([]);
    http.expectOne('/api/events/10/draw').flush(draw({ preview: [], warnings: ['A bracket of 16 needs exactly 3 byes'] }));
    await fixture.whenStable();
    expect(button(el, 'Lock draw').disabled).toBe(true);
    expect(el.querySelector('.warn-box')?.textContent).toContain('exactly 3 byes');
  });

  it('flights events have a scoring format too, starting from the flights settings', async () => {
    const { fixture, http, el } = await setup(DrawsPage, { id: '1', eventId: '10' });
    http.expectOne('/api/tournaments/1/draws').flush([]);
    http.expectOne('/api/events/10/draw').flush(
      draw({ flightFormat: { games: 3, points: 15, extension: true, description: 'Best of 3 · 15 points · win by 2, max 21', changeEnds: 'Change ends after each game, and at 8 in game 3' } }),
    );
    await fixture.whenStable();
    expect(el.querySelector('.fmt h3')?.textContent).toContain('Scoring format · flights');
    expect(el.querySelector('.fmt')?.textContent).toContain('Best of 3 · 15 points · win by 2, max 21');
    expect(el.querySelector<HTMLInputElement>('#points')!.value).toBe('15');
    button(el, 'Save format').click();
    const req = http.expectOne({ method: 'PUT', url: '/api/events/10/format' });
    expect(req.request.body).toEqual({ games: 3, points: 15, extension: true });
  });
});

describe('DeskPage', () => {
  const onCourt = match({ status: 'OnCourt', court: 1, calledAt: '2026-05-16T14:22:00Z', stage: 'A', round: 2, label: 'Flight A · Round 2' });
  const desk = {
    courtCount: 3,
    courts: [
      { court: 1, current: onCourt, off: false },
      { court: 2, current: null, off: false },
      { court: 3, current: null, off: false },
    ],
    queue: [{ match: match({ id: 2, code: 'R1-2', a: { entryId: 3, names: 'Wei Chen', clubs: 'COLUMBIA' } }), busy: [], resting: [] }],
    recent: [],
    restAdultMinutes: 10,
    restJuniorMinutes: 20,
    announceSeconds: 30,
  };

  it("shows today's matches by default; later days' matches only under All days", async () => {
    const { fixture, http, el } = await setup(DeskPage, { id: '1' });
    const tomorrow = match({ id: 7, code: 'R1-1', eventName: 'U13 Singles', eventDay: '2026-12-06',
      a: { entryId: 8, names: 'Ann Lee', clubs: 'CBA' }, b: { entryId: 9, names: 'Bo Park', clubs: 'CAT' } });
    http.expectOne('/api/tournaments/1/desk').flush({
      ...desk,
      queue: [...desk.queue, { match: tomorrow, busy: [], resting: [], later: true }],
    });
    await fixture.whenStable();
    const shown = () => Array.from(el.querySelectorAll('.q .names')).map((n) => n.textContent?.trim());
    expect(shown()).toEqual(['Wei Chen vs Paul Nair']);
    expect(button(el, 'Print cards for all').textContent).toContain('shown');
    button(el, 'All days').click();
    await fixture.whenStable();
    expect(button(el, 'All days').textContent).toContain('+1 later');
    expect(shown()).toEqual(['Wei Chen vs Paul Nair', 'Ann Lee vs Bo Park']);
    button(el, 'Today').click();
    await fixture.whenStable();
    expect(shown()).toEqual(['Wei Chen vs Paul Nair']);
  });

  it('shows the selected court and saves a result only when the score is valid', async () => {
    const { fixture, http, el } = await setup(DeskPage, { id: '1' });
    http.expectOne('/api/tournaments/1/desk').flush(desk);
    await fixture.whenStable();
    expect(el.querySelector('h1')?.textContent).toContain('Rahul Kim');
    expect(el.querySelector('.result')?.textContent).toContain('Winner stays in Flight A, loser moves to Flight B.');
    const inputs = el.querySelectorAll<HTMLInputElement>('input.box');
    type(inputs[0], '21'); // game 1, side A
    type(inputs[1], '25'); // game 1, side B (next box in tab order) -> invalid
    await fixture.whenStable();
    expect(button(el, 'Save result').disabled).toBe(true);
    expect(el.querySelector('.result')?.textContent).toContain('not possible');
    type(inputs[1], '15');
    type(inputs[2], '21');
    type(inputs[3], '17');
    await fixture.whenStable();
    expect(el.querySelector('.result')?.textContent).toContain('Rahul Kim stays in Flight A. Paul Nair moves to Flight B.');
    button(el, 'Save result').click();
    const req = http.expectOne({ method: 'POST', url: '/api/matches/1/result' });
    expect(req.request.body).toEqual({ games: [[21, 15], [21, 17]] });
    req.flush(match({ status: 'Done', games: [[21, 15], [21, 17]], winner: 'A' }));
    http.expectOne('/api/tournaments/1/desk').flush({ ...desk, courts: [{ court: 1, current: null }, { court: 2, current: null }] });
    await fixture.whenStable();
    expect(el.querySelector('.ok-box')?.textContent).toContain('Result saved and published');
  });

  it('calls a queued match to the first free court (or a chosen one) and prints its card', async () => {
    const open = vi.spyOn(window, 'open').mockImplementation(() => null);
    const { fixture, http, el } = await setup(DeskPage, { id: '1' });
    http.expectOne('/api/tournaments/1/desk').flush(desk);
    await fixture.whenStable();
    const pick = el.querySelector<HTMLSelectElement>('select.court-pick')!;
    expect(pick.value).toBe('2'); // first free court
    pick.value = '3';
    pick.dispatchEvent(new Event('change'));
    await fixture.whenStable();
    button(el, 'Call').click();
    const req = http.expectOne({ method: 'POST', url: '/api/matches/2/call' });
    expect(req.request.body).toEqual({ court: 3 });
    req.flush(match({ id: 2, status: 'OnCourt', court: 2 }));
    http.expectOne('/api/tournaments/1/desk').flush(desk);
    expect(open).toHaveBeenCalled();
    open.mockRestore();
  });

  it('records a walkover from the desk only with a reason', async () => {
    const { fixture, http, el } = await setup(DeskPage, { id: '1' });
    http.expectOne('/api/tournaments/1/desk').flush(desk);
    await fixture.whenStable();
    button(el, 'Walkover / retired').click();
    await fixture.whenStable();
    expect(button(el, 'Rahul Kim withdrew').disabled).toBe(true);
    type(el.querySelector<HTMLInputElement>('#wr')!, 'Injured');
    await fixture.whenStable();
    button(el, 'Rahul Kim withdrew').click();
    const req = http.expectOne({ method: 'POST', url: '/api/matches/1/walkover' });
    expect(req.request.body).toEqual({ winner: 'B', reason: 'Injured' });
  });

  it('a resting player blocks calling until "Ready now"; "Ready in" sets minutes from now', async () => {
    const soon = new Date(Date.now() + 8 * 60_000).toISOString();
    const resting = { ...desk, queue: [{ ...desk.queue[0], resting: [{ playerId: 7, name: 'Wei Chen', readyAt: soon }] }] };
    const { fixture, http, el } = await setup(DeskPage, { id: '1' });
    http.expectOne('/api/tournaments/1/desk').flush(resting);
    await fixture.whenStable();
    expect(el.querySelector('.rest-note')?.textContent).toContain('Resting · Wei Chen ready at');
    expect(button(el, 'Resting').disabled).toBe(true);
    // 8 minutes left: the choice starts on the nearest option, 10 min.
    const pick = el.querySelector<HTMLSelectElement>('.ready-pick')!;
    expect(pick.selectedOptions[0].textContent?.trim()).toBe('10 min');
    pick.selectedIndex = [...pick.options].findIndex((o) => o.textContent?.trim() === '30 min');
    pick.dispatchEvent(new Event('change'));
    await fixture.whenStable();
    button(el, 'Set time').click();
    expect(http.expectOne({ method: 'POST', url: '/api/tournaments/1/rest' }).request.body)
      .toEqual({ playerId: 7, readyNow: false, minutes: 30 });
    button(el, 'Ready now').click();
    const req = http.expectOne({ method: 'POST', url: '/api/tournaments/1/rest' });
    expect(req.request.body).toEqual({ playerId: 7, readyNow: true, minutes: 30 });
    req.flush(desk);
    await fixture.whenStable();
    expect(button(el, 'Call').disabled).toBe(false);
  });

  it('a match on court can move to another free court (card reprinted); a free court can be put out of action', async () => {
    const open = vi.spyOn(window, 'open').mockImplementation(() => null);
    const { fixture, http, el } = await setup(DeskPage, { id: '1' });
    http.expectOne('/api/tournaments/1/desk').flush(desk);
    await fixture.whenStable();
    const mv = el.querySelector<HTMLSelectElement>('#mv')!;
    mv.value = mv.options[2].value; // Court 3
    mv.dispatchEvent(new Event('change'));
    await fixture.whenStable();
    button(el, 'Move & reprint card').click();
    const req = http.expectOne({ method: 'POST', url: '/api/matches/1/move' });
    expect(req.request.body).toEqual({ court: 3 });
    req.flush(match({ status: 'OnCourt', court: 3 }));
    http.expectOne('/api/tournaments/1/desk').flush(desk);
    expect(open).toHaveBeenCalled();
    open.mockRestore();
    // Court 2 is free: put it out of action.
    (Array.from(el.querySelectorAll('button.court-btn'))[1] as HTMLButtonElement).click();
    await fixture.whenStable();
    button(el, 'Not in action').click();
    const off = http.expectOne({ method: 'PUT', url: '/api/tournaments/1/courts/2/off' });
    expect(off.request.body).toEqual({ off: true });
    off.flush({ ...desk, courts: desk.courts.map((c) => (c.court === 2 ? { ...c, off: true } : c)) });
    await fixture.whenStable();
    expect(el.querySelector('.court-btn.off')?.textContent).toContain('NOT IN ACTION');
    expect(el.querySelector<HTMLSelectElement>('select.court-pick')!.value).toBe('3'); // court 2 can't be picked
  });

  it('recalls a match on court to the queue after asking; cancelling sends nothing; free courts have no button', async () => {
    const ask = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const { fixture, http, el } = await setup(DeskPage, { id: '1' });
    http.expectOne('/api/tournaments/1/desk').flush(desk);
    await fixture.whenStable();
    button(el, 'Recall to queue').click();
    expect(ask.mock.calls[0][0]).toContain('from court 1');
    http.expectNone({ method: 'POST', url: '/api/matches/1/uncall' });

    ask.mockReturnValue(true);
    button(el, 'Recall to queue').click();
    http.expectOne({ method: 'POST', url: '/api/matches/1/uncall' }).flush(match({ status: 'Ready', court: null }));
    const freed = { ...desk, courts: desk.courts.map((c) => (c.court === 1 ? { ...c, current: null } : c)) };
    http.expectOne('/api/tournaments/1/desk').flush(freed);
    await fixture.whenStable();
    expect(el.querySelector('h1')?.textContent).toContain('Court 1');
    expect(Array.from(el.querySelectorAll('button')).some((b) => b.textContent?.includes('Recall to queue'))).toBe(false);
    ask.mockRestore();
  });
});

describe('MatchCardsPage', () => {
  it('prints one box per game in the event format and no seeds', async () => {
    const printSpy = vi.spyOn(window, 'print').mockImplementation(() => undefined);
    const { fixture, http, el } = await setup(MatchCardsPage, { tid: '1', ids: '1,2' });
    http.expectOne((r) => r.url === '/api/tournaments/1/matches' && r.params.get('ids') === '1,2').flush([
      match({ court: 4 }),
      match({ id: 2, eventName: "Open Women's Singles", format: { games: 1, points: 30, extension: false, description: '1 game · 30 points · no extension', changeEnds: 'Change ends at 15' } }),
    ]);
    await fixture.whenStable();
    const cards = el.querySelectorAll('.mc');
    expect(cards.length).toBe(2);
    expect(cards[0].querySelectorAll('tbody tr:first-child .mc-box').length).toBe(3);
    expect(cards[1].querySelectorAll('tbody tr:first-child .mc-box').length).toBe(1);
    expect(el.textContent?.toLowerCase()).not.toContain('seed');
    expect(cards[0].querySelector('.mc-court')?.textContent).toContain('4');
    expect(cards[0].querySelector('.mc-foot')?.textContent).toContain('Change ends after each game, and at 11 in game 3.');
    expect(cards[1].querySelector('.mc-foot')?.textContent).toContain('Change ends at 15.');
    printSpy.mockRestore();
  });

  it('moves the print on the card with the card position buttons and remembers it', async () => {
    localStorage.removeItem(CARD_OFFSET_KEY);
    const printSpy = vi.spyOn(window, 'print').mockImplementation(() => undefined);
    const { fixture, http, el } = await setup(MatchCardsPage, { tid: '1', ids: '1' });
    http.expectOne((r) => r.url === '/api/tournaments/1/matches').flush([match({ court: 4 })]);
    await fixture.whenStable();
    expect(el.querySelector('.pos-val')?.textContent).toContain('as designed');

    const click = (label: string) => (el.querySelector(`button[aria-label="${label}"]`) as HTMLButtonElement).click();
    click('Move right');
    click('Move right');
    click('Move up');
    fixture.detectChanges();
    const card = el.querySelector('.mc') as HTMLElement;
    expect(card.style.getPropertyValue('--mc-x')).toBe('2mm');
    expect(card.style.getPropertyValue('--mc-y')).toBe('-1mm');
    expect(el.querySelector('.pos-val')?.textContent).toContain('2 mm right, 1 mm up');
    expect(loadPrintOffset(CARD_OFFSET_KEY)).toEqual({ x: 2, y: -1 });

    button(el, 'Reset').click();
    fixture.detectChanges();
    expect(loadPrintOffset(CARD_OFFSET_KEY)).toEqual({ x: 0, y: 0 });
    printSpy.mockRestore();
  });
});

describe('card position', () => {
  it('keeps the saved offset within ±10 mm and survives bad data', () => {
    const store = new Map<string, string>();
    const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) };
    savePrintOffset(CARD_OFFSET_KEY, { x: 25, y: -3.4 }, storage);
    expect(loadPrintOffset(CARD_OFFSET_KEY, storage)).toEqual({ x: 10, y: -3 });
    store.set(CARD_OFFSET_KEY, 'not json');
    expect(loadPrintOffset(CARD_OFFSET_KEY, storage)).toEqual({ x: 0, y: 0 });
    expect(offsetText({ x: 0, y: 0 })).toBe('as designed');
    expect(offsetText({ x: -3, y: 2 })).toBe('3 mm left, 2 mm down');
  });
});

describe('EditDrawPage', () => {
  /** The list-view tests pick matches from the list; the bracket tests open on the default view. */
  async function open(matches: ReturnType<typeof match>[], view: 'list' | 'sheet' = 'list', planned = 'Flights', extra: object = {}) {
    if (view === 'list') localStorage.setItem('editDrawView', 'list');
    else localStorage.removeItem('editDrawView');
    const ctx = await setup(EditDrawPage, { id: '1' });
    ctx.http.expectOne('/api/tournaments/1/draws').flush([
      { eventId: 10, code: 'MS', name: "Open Men's Singles", ageGroup: 'Open', discipline: 'Singles', entries: 12,
        plannedFormat: planned, locked: true, played: 1, total: 20, ...extra },
    ]);
    ctx.http.expectOne('/api/tournaments/1/matches').flush(matches);
    ctx.http.expectOne('/api/tournaments/1/entries').flush([]);
    ctx.http.expectOne('/api/tournaments/1/changes').flush([]);
    await ctx.fixture.whenStable();
    return ctx;
  }

  describe('matches played dots (minimum promised)', () => {
    const r1 = match({ status: 'Done', games: [[21, 10], [21, 12]], winner: 'A' });
    const a2 = match({ id: 2, code: 'A2-1', stage: 'A', round: 2, label: 'Flight A · Round 2', b: null, bNote: 'Winner of R1-2', status: 'Waiting' });
    const tournament = (minMatches: number | null) => ({
      id: 1, name: 'Cup', startDate: '2026-12-05', endDate: '2026-12-06', venue: '', showOnWebsite: false, minMatches,
    });

    it('shows red/yellow/green dots on the bracket and in the list, with "out" for a player who is short', async () => {
      const { fixture, http, el } = await open([r1, a2], 'sheet');
      http.expectOne('/api/tournaments/1').flush(tournament(3));
      await fixture.whenStable();
      const groups = Array.from(el.querySelectorAll('lib-bracket-sheet g.dots'));
      const titles = groups.map((g) => g.querySelector('title')?.textContent);
      expect(titles).toContain('Rahul Kim: 1 of 3 matches played · still in');
      expect(titles).toContain('Paul Nair: 1 of 3 matches played · out, 2 short');
      const rahul = groups[titles.indexOf('Rahul Kim: 1 of 3 matches played · still in')];
      expect(Array.from(rahul.querySelectorAll('circle')).map((c) => [c.getAttribute('stroke'), c.getAttribute('fill')])).toEqual([
        ['#dc2626', '#dc2626'], ['#eab308', 'none'], ['#16a34a', 'none'],
      ]);
      expect(el.querySelector('.dots-tag.out')?.textContent).toBe('out');

      button(el, 'List').click();
      await fixture.whenStable();
      const list = el.querySelector('.list') as HTMLElement;
      expect(list.querySelectorAll('lib-played-dots .pd').length).toBeGreaterThan(0);
      expect(list.querySelector('lib-played-dots .out')?.textContent).toBe('out');
    });

    it('shows no dots when the tournament has no minimum, or in a round robin', async () => {
      const off = await open([r1, a2], 'sheet');
      off.http.expectOne('/api/tournaments/1').flush(tournament(null));
      await off.fixture.whenStable();
      expect(off.el.querySelector('g.dots')).toBeNull();
      TestBed.resetTestingModule();

      const rr = await open([match({ stage: 'RR', code: 'RR-1', status: 'Done', games: [[30, 20]], winner: 'A' })], 'list', 'RoundRobin');
      rr.http.expectOne('/api/tournaments/1').flush(tournament(3));
      await rr.fixture.whenStable();
      expect(rr.el.querySelector('lib-played-dots .pd')).toBeNull();
    });
  });

  it('has the prototype title and previews what a corrected result changes', async () => {
    const done = match({ status: 'Done', games: [[21, 10], [21, 12]], winner: 'A' });
    const { fixture, http, el } = await open([done]);
    expect(el.querySelector('h1')?.textContent).toContain("Edit draw · Open Men's Singles");
    expect(el.querySelector('.tag')?.textContent).toContain('PLAYED');
    (el.querySelector('button.m') as HTMLButtonElement).click();
    await fixture.whenStable();
    expect(el.querySelector('.impact')?.textContent).toContain('Change a score above');
    const inputs = el.querySelectorAll<HTMLInputElement>('input.box');
    type(inputs[0], '10');
    type(inputs[1], '21');
    type(inputs[2], '12');
    type(inputs[3], '21');
    const preview = http.expectOne({ method: 'POST', url: '/api/matches/1/correct/preview' });
    expect(preview.request.body).toEqual({ games: [[10, 21], [12, 21]] });
    preview.flush(['The winner changes. These matches change:', 'Flight A · Round 2 (A2-1): Paul Nair vs nobody yet']);
    await fixture.whenStable();
    expect(el.querySelector('.impact.warn')?.textContent).toContain('A2-1');
    const apply = button(el, 'Apply change');
    expect(apply.disabled).toBe(true);
    type(el.querySelector<HTMLInputElement>('#why')!, 'Wrong winner reported');
    await fixture.whenStable();
    expect(apply.disabled).toBe(false);
  });

  it('a bye can be filled by moving a player from another unplayed match', async () => {
    const bye = match({ id: 1, status: 'Bye', b: null, bNote: 'Bye' });
    const other = match({ id: 2, code: 'R1-2', status: 'Ready', a: { entryId: 3, names: 'Wei Chen', clubs: 'COLUMBIA' },
      b: { entryId: 4, names: 'Omar Tran', clubs: 'NVBC' } });
    const { fixture, http, el } = await open([bye, other]);
    (el.querySelector('button.m') as HTMLButtonElement).click();
    await fixture.whenStable();
    expect(el.textContent).toContain('Fill the bye');
    expect(el.textContent).toContain('Rahul Kim has a bye');
    const select = el.querySelector<HTMLSelectElement>('#fill')!;
    select.value = 'swap:2:B';
    select.dispatchEvent(new Event('change'));
    await fixture.whenStable();
    expect(el.textContent).toContain('Omar Tran moves here from R1-2; Wei Chen then has a bye instead.');
    type(el.querySelector<HTMLInputElement>('#why')!, 'Give the top seed a match');
    await fixture.whenStable();
    button(el, 'Apply change').click();
    const req = http.expectOne({ method: 'POST', url: '/api/matches/swap' });
    expect(req.request.body).toEqual({ matchA: 1, sideA: 'B', matchB: 2, sideB: 'B', reason: 'Give the top seed a match' });
  });

  describe('real-wins routing: empty places and moving players between flights', () => {
    const wei = { entryId: 3, names: 'Wei Chen', clubs: 'COLUMBIA' };
    const omar = { entryId: 4, names: 'Omar Tran', clubs: 'NVBC' };
    // Flight B · Round 3 with both places empty (their players went to Flight C), and a full Flight C match.
    const b31 = () => match({ id: 1, code: 'B3-1', stage: 'B', round: 3, label: 'Flight B · Round 3', status: 'Waiting',
      a: null, b: null, aNote: 'Empty place', bNote: 'Empty place', aFrom: 'Loser of A2-1', bFrom: 'Loser of A2-2', aOpen: true, bOpen: true });
    const c21 = () => match({ id: 2, code: 'C2-1', stage: 'C', round: 2, label: 'Flight C · Round 2', status: 'Ready', a: wei, b: omar });
    const realWins = { realWins: true, alerts: ['Alex Morgan lost A3-1 and drops to Flight B, but no place is empty there. Put them in with Edit draw.'] };

    it('shows who still needs a place, and fills an empty place from another flight only after confirming', async () => {
      const { fixture, http, el } = await open([b31(), c21()], 'list', 'Flights', realWins);
      expect(el.querySelector('.alerts')?.textContent).toContain('Alex Morgan lost A3-1 and drops to Flight B');
      (el.querySelector('button.m') as HTMLButtonElement).click();
      await fixture.whenStable();
      expect(el.textContent).toContain('Fill an empty place');
      el.querySelector<HTMLInputElement>('input[name=fs][value=B]')!.dispatchEvent(new Event('change'));
      const select = el.querySelector<HTMLSelectElement>('#eput')!;
      expect(Array.from(select.options).map((o) => o.text)).toContain('Omar Tran (C2-1 · Flight C)');
      select.value = 'swap:2:B';
      select.dispatchEvent(new Event('change'));
      await fixture.whenStable();
      expect(el.textContent).toContain('Omar Tran moves here from C2-1; their place there stays empty (no bye).');
      type(el.querySelector<HTMLInputElement>('#why')!, 'Even out Flight B');
      await fixture.whenStable();
      button(el, 'Apply change').click();
      await fixture.whenStable();
      // Nothing is sent until the flight change is confirmed.
      http.expectNone({ method: 'POST', url: '/api/matches/swap' });
      const dialog = el.querySelector('[role=dialog]')!;
      expect(dialog.textContent).toContain('Move this player to another flight?');
      expect(dialog.textContent).toContain('Omar Tran: Flight C · C2-1 place 2 → Flight B · B3-1 place 2');
      expect(dialog.textContent).toContain('C2-1 place 2 stays empty (no bye is given)');
      button(el, 'Cancel').click();
      await fixture.whenStable();
      expect(el.querySelector('[role=dialog]')).toBeNull();
      http.expectNone({ method: 'POST', url: '/api/matches/swap' });
      button(el, 'Apply change').click();
      await fixture.whenStable();
      button(el, 'Yes, move player').click();
      const req = http.expectOne({ method: 'POST', url: '/api/matches/swap' });
      expect(req.request.body).toEqual({ matchA: 1, sideA: 'B', matchB: 2, sideB: 'B', reason: 'Even out Flight B' });
    });

    it('moves a player from a full match into an empty place in another flight (confirmed)', async () => {
      const { fixture, http, el } = await open([b31(), c21()], 'list', 'Flights', realWins);
      (el.querySelectorAll('button.m')[1] as HTMLButtonElement).click();
      await fixture.whenStable();
      const out = el.querySelector<HTMLSelectElement>('#out')!;
      out.value = 'B';
      out.dispatchEvent(new Event('change'));
      const select = el.querySelector<HTMLSelectElement>('#in')!;
      expect(Array.from(select.options).map((o) => o.text)).toContain('Empty place in B3-1 (Flight B)');
      select.value = 'swap:1:A';
      select.dispatchEvent(new Event('change'));
      type(el.querySelector<HTMLInputElement>('#why')!, 'Belongs in Flight B');
      await fixture.whenStable();
      button(el, 'Apply change').click();
      await fixture.whenStable();
      const dialog = el.querySelector('[role=dialog]')!;
      expect(dialog.textContent).toContain('Omar Tran: Flight C · C2-1 place 2 → Flight B · B3-1 place 1');
      button(el, 'Yes, move player').click();
      const req = http.expectOne({ method: 'POST', url: '/api/matches/swap' });
      expect(req.request.body).toEqual({ matchA: 2, sideA: 'B', matchB: 1, sideB: 'A', reason: 'Belongs in Flight B' });
    });
  });

  it('a walkover on an unplayed match needs a reason and gives the win to the other side', async () => {
    const ready = match({ status: 'Ready' });
    const { fixture, http, el } = await open([ready]);
    (el.querySelector('button.m') as HTMLButtonElement).click();
    await fixture.whenStable();
    button(el, 'Paul Nair withdraws').click();
    await fixture.whenStable();
    expect(el.textContent).toContain('Add a reason to apply.');
    type(el.querySelector<HTMLInputElement>('#why')!, 'Did not show up');
    await fixture.whenStable();
    expect(el.textContent).toContain('Rahul Kim wins by walkover.');
    button(el, 'Apply change').click();
    const req = http.expectOne({ method: 'POST', url: '/api/matches/1/walkover' });
    expect(req.request.body).toEqual({ winner: 'A', reason: 'Did not show up' });
  });

  // Flight C · Round 2: Rahul Kim (known) vs "Loser of R1-4" (not played yet).
  const waitingMatch = () =>
    match({ id: 1, code: 'C2-1', stage: 'C', round: 2, status: 'Waiting', b: null, bNote: 'Loser of R1-4', bFrom: 'Loser of R1-4' });
  const otherMatch = () =>
    match({ id: 2, code: 'C2-2', stage: 'C', round: 2, status: 'Ready', a: { entryId: 3, names: 'Wei Chen', clubs: 'COLUMBIA' },
      b: { entryId: 4, names: 'Omar Tran', clubs: 'NVBC' } });

  it('a player waiting for an unknown opponent can be given a bye', async () => {
    const { fixture, http, el } = await open([waitingMatch(), otherMatch()]);
    (el.querySelector('button.m') as HTMLButtonElement).click();
    await fixture.whenStable();
    expect(el.textContent).toContain('Rahul Kim is waiting for the loser of R1-4');
    el.querySelector<HTMLInputElement>('input[value=bye]')!.dispatchEvent(new Event('change'));
    await fixture.whenStable();
    expect(el.textContent).toContain('The loser of R1-4 will then have no match in this flight.');
    type(el.querySelector<HTMLInputElement>('#why')!, 'R1-4 is running very late');
    await fixture.whenStable();
    button(el, 'Apply change').click();
    const req = http.expectOne({ method: 'POST', url: '/api/matches/1/bye' });
    expect(req.request.body).toEqual({ side: 'B', reason: 'R1-4 is running very late' });
  });

  it('another player can be put in to play the waiting player, or the waiting player swapped', async () => {
    const { fixture, http, el } = await open([waitingMatch(), otherMatch()]);
    (el.querySelector('button.m') as HTMLButtonElement).click();
    await fixture.whenStable();
    // Put Omar Tran into the waiting place: he moves from C2-2, so Wei Chen has a bye there.
    el.querySelector<HTMLInputElement>('input[value=fillOpen]')!.dispatchEvent(new Event('change'));
    await fixture.whenStable();
    const select = el.querySelector<HTMLSelectElement>('#wput')!;
    select.value = 'swap:2:B';
    select.dispatchEvent(new Event('change'));
    await fixture.whenStable();
    expect(el.textContent).toContain('Omar Tran moves here from C2-2 to play Rahul Kim');
    expect(el.textContent).toContain('Wei Chen then has a bye.');
    type(el.querySelector<HTMLInputElement>('#why')!, 'Keep the courts busy');
    await fixture.whenStable();
    button(el, 'Apply change').click();
    const fill = http.expectOne({ method: 'POST', url: '/api/matches/swap' });
    expect(fill.request.body).toEqual({ matchA: 1, sideA: 'B', matchB: 2, sideB: 'B', reason: 'Keep the courts busy' });
  });

  it('swapping the waiting player moves the known player, not the empty place', async () => {
    const { fixture, http, el } = await open([waitingMatch(), otherMatch()]);
    (el.querySelector('button.m') as HTMLButtonElement).click();
    await fixture.whenStable();
    const select = el.querySelector<HTMLSelectElement>('#wput')!;
    select.value = 'swap:2:A';
    select.dispatchEvent(new Event('change'));
    await fixture.whenStable();
    expect(el.textContent).toContain('Wei Chen and Rahul Kim swap places.');
    type(el.querySelector<HTMLInputElement>('#why')!, 'Same club');
    await fixture.whenStable();
    button(el, 'Apply change').click();
    const req = http.expectOne({ method: 'POST', url: '/api/matches/swap' });
    expect(req.request.body).toEqual({ matchA: 1, sideA: 'A', matchB: 2, sideB: 'A', reason: 'Same club' });
  });

  it('a bye the admin gave can be undone', async () => {
    const given = match({ id: 1, code: 'C2-1', stage: 'C', round: 2, status: 'Bye', b: null, bNote: 'Bye',
      bFrom: 'Loser of R1-4', bByeSet: true });
    const { fixture, http, el } = await open([given]);
    (el.querySelector('button.m') as HTMLButtonElement).click();
    await fixture.whenStable();
    button(el, 'Put back the loser of R1-4').click();
    type(el.querySelector<HTMLInputElement>('#why')!, 'R1-4 has finished');
    await fixture.whenStable();
    button(el, 'Apply change').click();
    const req = http.expectOne({ method: 'POST', url: '/api/matches/1/restore' });
    expect(req.request.body).toEqual({ side: 'B', reason: 'R1-4 has finished' });
  });

  // ---- Bracket sheets view (default) ----------------------------------------------------------------

  const r1 = (pos: number, a: string, b: string, partial: Partial<ReturnType<typeof match>> = {}) =>
    match({ id: pos, code: `R1-${pos}`, stage: 'R1', round: 1, position: pos, status: 'Ready',
      a: { entryId: pos * 10, names: a, clubs: 'CBA' }, b: { entryId: pos * 10 + 1, names: b, clubs: 'NVBC' }, ...partial });
  const flightDraw = () => [
    r1(1, 'Seed One', 'Seed Eight', { status: 'Done', winner: 'A', games: [[21, 10], [21, 12]] }),
    r1(2, 'Seed Five', 'Seed Four'),
    r1(3, 'Seed Three', 'Seed Six'),
    r1(4, 'Seed Seven', 'Seed Two'),
    match({ id: 5, code: 'A2-1', stage: 'A', round: 2, position: 1, status: 'Waiting', a: { entryId: 10, names: 'Seed One', clubs: 'CBA' },
      b: null, bNote: 'Winner of R1-2', bFrom: 'Winner of R1-2' }),
    match({ id: 6, code: 'A2-2', stage: 'A', round: 2, position: 2, status: 'Waiting', a: null, b: null, aNote: 'Winner of R1-3', bNote: 'Winner of R1-4' }),
    match({ id: 7, code: 'A3-1', stage: 'A', round: 3, position: 1, status: 'Waiting', a: null, b: null, aNote: 'Winner of A2-1', bNote: 'Winner of A2-2' }),
  ];

  it('opens on the bracket; clicking a match selects it, and a correction marks what changes', async () => {
    const { fixture, http, el } = await open(flightDraw(), 'sheet');
    expect(button(el, 'Bracket sheets').getAttribute('aria-pressed')).toBe('true');
    expect(el.querySelector('lib-bracket-sheet')).not.toBeNull();
    const pairRect = (code: string) =>
      Array.from(el.querySelectorAll<SVGRectElement>('rect.pair')).find((r) => r.querySelector('title')?.textContent?.startsWith(code))!;
    pairRect('R1-1').dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await fixture.whenStable();
    expect(el.querySelector('#ed')?.textContent).toContain('Seed One vs Seed Eight');
    expect(pairRect('R1-1').classList).toContain('sel');
    const inputs = el.querySelectorAll<HTMLInputElement>('input.box');
    type(inputs[0], '10');
    type(inputs[1], '21');
    type(inputs[2], '12');
    type(inputs[3], '21');
    http.expectOne({ method: 'POST', url: '/api/matches/1/correct/preview' })
      .flush(['The winner changes. These matches change:', 'Flight A · Round 2 (A2-1): Seed Eight vs nobody yet']);
    await fixture.whenStable();
    expect(pairRect('A2-1').classList).toContain('impact');
    expect(el.textContent).toContain('CHANGES');
  });

  it('a player can be picked on the bracket to swap in', async () => {
    const { fixture, http, el } = await open(flightDraw(), 'sheet');
    const pairRect = (code: string) =>
      Array.from(el.querySelectorAll<SVGRectElement>('rect.pair')).find((r) => r.querySelector('title')?.textContent?.startsWith(code))!;
    pairRect('R1-2').dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await fixture.whenStable();
    button(el, 'Pick on bracket').click();
    await fixture.whenStable();
    const seedTwo = Array.from(el.querySelectorAll<SVGTextElement>('text.name.pickable')).find((t) => t.textContent?.includes('Seed Two'))!;
    seedTwo.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await fixture.whenStable();
    expect(el.querySelector<HTMLSelectElement>('#in')!.value).toBe('swap:4:B');
    type(el.querySelector<HTMLInputElement>('#why')!, 'Same club');
    await fixture.whenStable();
    button(el, 'Apply change').click();
    expect(http.expectOne({ method: 'POST', url: '/api/matches/swap' }).request.body).toEqual({
      matchA: 2, sideA: 'A', matchB: 4, sideB: 'B', reason: 'Same club',
    });
  });

  it('round robins: clicking a grid cell opens that match', async () => {
    const rr = match({ id: 9, code: 'RR-1-1', stage: 'RR', round: 1, position: 1, status: 'Ready',
      a: { entryId: 1, names: 'Ann Lee', clubs: 'CBA' }, b: { entryId: 2, names: 'Bea Kim', clubs: 'MD' } });
    const { fixture, el } = await open([rr], 'sheet', 'RoundRobin');
    expect(button(el, 'Grid sheet').getAttribute('aria-pressed')).toBe('true');
    (el.querySelector('td.cell-btn button') as HTMLButtonElement).click();
    await fixture.whenStable();
    expect(el.querySelector('#ed')?.textContent).toContain('Ann Lee vs Bea Kim');
    expect(el.querySelector('td.cell-btn.sel')).not.toBeNull();
    localStorage.removeItem('editDrawView');
  });

  it('round-robin matches offer a walkover but no swap or replace', async () => {
    const rr = match({ id: 9, code: 'RR-1-1', stage: 'RR', round: 1, position: 1, status: 'Ready', label: 'Round robin · Round 1',
      a: { entryId: 1, names: 'Ann Lee', clubs: 'CBA' }, b: { entryId: 2, names: 'Bea Kim', clubs: 'MD' } });
    const { fixture, http, el } = await open([rr], 'list', 'RoundRobin');
    (el.querySelector('button.m') as HTMLButtonElement).click();
    await fixture.whenStable();
    expect(el.textContent).not.toContain('Swap or replace');
    expect(el.querySelector('#in')).toBeNull();
    button(el, "Ann Lee can't play").click();
    type(el.querySelector<HTMLInputElement>('#why')!, 'Injured');
    await fixture.whenStable();
    expect(el.textContent).toContain('Bea Kim wins by walkover.');
    button(el, 'Apply change').click();
    expect(http.expectOne({ method: 'POST', url: '/api/matches/9/walkover' }).request.body).toEqual({ winner: 'B', reason: 'Injured' });
    localStorage.removeItem('editDrawView');
  });

  it('round robin: withdrawal has its own player, reason and in-page confirmation', async () => {
    const mk = (id: number, a: [number, string], b: [number, string]) =>
      match({ id, code: `RR-1-${id}`, stage: 'RR', round: 1, position: id, status: 'Ready', label: 'Round robin · Round 1',
        a: { entryId: a[0], names: a[1], clubs: 'CBA' }, b: { entryId: b[0], names: b[1], clubs: 'MD' } });
    const { fixture, http, el } = await open([mk(1, [1, 'Ann Lee'], [2, 'Bea Kim']), mk(2, [3, 'Cat Wu'], [1, 'Ann Lee'])], 'list', 'RoundRobin');
    const withdrawBtn = () => button(el, 'Withdraw…');
    expect(withdrawBtn().disabled).toBe(true);
    const sel = el.querySelector<HTMLSelectElement>('#wplayer')!;
    sel.value = '1';
    sel.dispatchEvent(new Event('change'));
    type(el.querySelector<HTMLInputElement>('#wreason')!, 'Injured');
    await fixture.whenStable();
    withdrawBtn().click();
    await fixture.whenStable();
    expect(el.querySelector('.confirm-box')?.textContent).toContain('Withdraw Ann Lee?');
    expect(el.querySelector('.confirm-box')?.textContent).toContain('2 matches will stop counting');
    http.expectNone({ method: 'POST' });
    button(el, 'Yes, withdraw').click();
    expect(http.expectOne({ method: 'POST', url: '/api/entries/1/withdraw' }).request.body).toEqual({ reason: 'Injured' });
    localStorage.removeItem('editDrawView');
  });

  it('a played result (here a walkover) can be undone, with its knock-on effects shown first', async () => {
    const done = match({ status: 'Done', winner: 'A', walkover: true, games: [] });
    const { fixture, http, el } = await open([done]);
    (el.querySelector('button.m') as HTMLButtonElement).click();
    await fixture.whenStable();
    button(el, 'Undo the walkover').click();
    http.expectOne({ method: 'POST', url: '/api/matches/1/undo/preview' })
      .flush(['Undoing it changes these matches:', 'Flight A · Round 2 (A2-1): nobody yet vs Wei Chen']);
    await fixture.whenStable();
    expect(el.querySelector('.impact.warn')?.textContent).toContain('A2-1');
    expect(el.querySelector('app-score-form')).toBeNull();
    type(el.querySelector<HTMLInputElement>('#why')!, 'Wrong match marked');
    await fixture.whenStable();
    button(el, 'Apply change').click();
    expect(http.expectOne({ method: 'POST', url: '/api/matches/1/undo' }).request.body).toEqual({ reason: 'Wrong match marked' });
  });

  it('a replacement from the wait list can be undone while the match is unplayed', async () => {
    const m = match({ status: 'Ready', aReplaced: 'Omar Park' });
    const { fixture, http, el } = await open([m]);
    (el.querySelector('button.m') as HTMLButtonElement).click();
    await fixture.whenStable();
    button(el, 'Put Omar Park back in place of Rahul Kim').click();
    type(el.querySelector<HTMLInputElement>('#why')!, 'Wrong player marked injured');
    await fixture.whenStable();
    button(el, 'Apply change').click();
    expect(http.expectOne({ method: 'POST', url: '/api/matches/1/original' }).request.body).toEqual({
      side: 'A', reason: 'Wrong player marked injured',
    });
  });

  it('round robin: a withdrawn player can be brought back, with walkovers against them undone', async () => {
    const mk = (id: number, partial: Partial<ReturnType<typeof match>>) =>
      match({ id, code: `RR-1-${id}`, stage: 'RR', round: 1, position: id, label: 'Round robin · Round 1',
        a: { entryId: 1, names: 'Ann Lee', clubs: 'CBA' }, b: { entryId: id + 1, names: `Player ${id}`, clubs: 'MD' }, ...partial });
    localStorage.setItem('editDrawView', 'list');
    const ctx = await setup(EditDrawPage, { id: '1' });
    ctx.http.expectOne('/api/tournaments/1/draws').flush([
      { eventId: 10, code: 'WS', name: "Open Women's Singles", ageGroup: 'Open', discipline: 'Singles', entries: 4,
        plannedFormat: 'RoundRobin', locked: true, played: 1, total: 6 },
    ]);
    ctx.http.expectOne('/api/tournaments/1/matches').flush([
      mk(1, { status: 'Done', winner: 'A', games: [[30, 20]] }),
      mk(2, { status: 'Done', winner: 'B', walkover: true, games: [] }),
      mk(3, { status: 'Void' }),
    ]);
    ctx.http.expectOne('/api/tournaments/1/entries').flush([
      { eventId: 10, code: 'WS', name: "Open Women's Singles", ageGroup: 'Open', discipline: 'Singles', maxEntries: 64, locked: true,
        entries: [{ id: 1, names: 'Ann Lee', clubs: 'CBA', partnerStatus: 'Singles', teamLevel: 5, regOrder: 1, hidden: false,
          withdrawn: true, waitList: false, seed: null, bye: false }] },
    ]);
    ctx.http.expectOne('/api/tournaments/1/changes').flush([]);
    await ctx.fixture.whenStable();
    const { fixture, http, el } = ctx;
    button(el, 'Bring back…').click();
    await fixture.whenStable();
    const box = el.querySelector('.back-box')!;
    expect(box.textContent).toContain('Bring back Ann Lee?');
    expect(box.textContent).toContain('1 played result is restored');
    expect(box.textContent).toContain('Also undo the 1 walkover');
    type(el.querySelector<HTMLInputElement>('#breason')!, 'Withdrawn by mistake');
    await fixture.whenStable();
    button(el, 'Yes, bring back').click();
    expect(http.expectOne({ method: 'POST', url: '/api/entries/1/restore' }).request.body).toEqual({
      reason: 'Withdrawn by mistake', undoWalkovers: true,
    });
    localStorage.removeItem('editDrawView');
  });

});

describe('ScoreForm', () => {
  it('tabs game by game, and opens Game 3 only at one game each', async () => {
    await TestBed.configureTestingModule({ imports: [ScoreForm] }).compileComponents();
    const fixture = TestBed.createComponent(ScoreForm);
    fixture.componentRef.setInput('format', { games: 3, points: 21, extension: true, description: '', changeEnds: '' });
    fixture.componentRef.setInput('rows', [['', ''], ['', ''], ['', '']]);
    fixture.componentRef.setInput('nameA', 'Ann');
    fixture.componentRef.setInput('nameB', 'Bea');
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const boxes = () => Array.from(el.querySelectorAll<HTMLInputElement>('input.box'));
    // Page (and so Tab) order: Game 1 Ann, Game 1 Bea, Game 2 Ann, Game 2 Bea, Game 3 Ann, Game 3 Bea.
    expect(boxes().map((b) => b.getAttribute('aria-label'))).toEqual([
      'Game 1 points for Ann', 'Game 1 points for Bea', 'Game 2 points for Ann',
      'Game 2 points for Bea', 'Game 3 points for Ann', 'Game 3 points for Bea',
    ]);
    const disabled = () => boxes().map((b) => b.disabled);
    expect(disabled()).toEqual([false, false, true, true, true, true]);
    const fill = async (i: number, v: string) => {
      type(boxes()[i], v);
      fixture.detectChanges();
      await fixture.whenStable();
    };
    await fill(0, '21');
    await fill(1, '15');
    expect(disabled()).toEqual([false, false, false, false, true, true]); // game 2 opens
    await fill(2, '21');
    await fill(3, '18');
    expect(disabled()).toEqual([false, false, false, false, true, true]); // 2–0: game 3 not needed
    expect(el.textContent).toContain('Not needed');
    await fill(3, '23'); // game 2 now 21–23: one game each
    expect(disabled()).toEqual([false, false, false, false, false, false]); // game 3 opens
  });
});
