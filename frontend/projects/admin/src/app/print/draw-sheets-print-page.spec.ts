import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { DrawSheetsPrintPage } from './draw-sheets-print-page';
import { draw, match } from '../play/test-data';

const flightMatches = [
  match(),
  match({ id: 2, code: 'R1-2', position: 2, a: { entryId: 3, names: 'Wei Chen', clubs: 'COLUMBIA' }, b: null, bNote: 'Bye', status: 'Bye' }),
  match({ id: 3, code: 'A2-1', stage: 'A', round: 2, a: null, b: null, aNote: 'Winner of R1-1', bNote: 'Winner of R1-2', status: 'Waiting' }),
  match({ id: 4, code: 'C2-1', stage: 'C', round: 2, a: null, b: null, aNote: 'Loser of R1-1', bNote: 'Bye', status: 'Waiting' }),
  match({ id: 5, eventId: 99, code: 'R1-1', a: { entryId: 9, names: 'Other Event', clubs: 'X' } }),
];

async function open(inputs: Record<string, string>, planned = 'Flights', matches = flightMatches) {
  const printSpy = vi.spyOn(window, 'print').mockImplementation(() => undefined);
  vi.useFakeTimers();
  await TestBed.configureTestingModule({
    imports: [DrawSheetsPrintPage],
    providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
  }).compileComponents();
  const fixture = TestBed.createComponent(DrawSheetsPrintPage);
  Object.entries({ tid: '1', eventId: '10', ...inputs }).forEach(([k, v]) => fixture.componentRef.setInput(k, v));
  const http = TestBed.inject(HttpTestingController);
  fixture.detectChanges();
  http.expectOne('/api/tournaments/1/draws').flush([
    { eventId: 10, code: 'MS', name: "Open Men's Singles", ageGroup: 'Open', discipline: 'Singles', entries: 9,
      plannedFormat: planned, locked: true, played: 0, total: 4 },
  ]);
  http.expectOne('/api/tournaments/1/matches').flush(matches);
  http.expectOne('/api/tournaments/1/entries').flush([]);
  http.expectOne('/api/events/10/draw').flush(draw({ entries: [{ id: 1, names: 'Rahul Kim', clubs: 'CBA', teamLevel: 8, seed: 1, bye: false }] }));
  fixture.detectChanges();
  vi.advanceTimersByTime(600);
  vi.useRealTimers();
  return { el: fixture.nativeElement as HTMLElement, printSpy };
}

afterEach(() => vi.restoreAllMocks());

describe('DrawSheetsPrintPage', () => {
  it('prints one A4 page per flight with only the event and flight title, and no seeds', async () => {
    const { el, printSpy } = await open({});
    const pages = el.querySelectorAll('.dp-page');
    expect(pages.length).toBe(2);
    expect(pages[0].querySelector('.dp-title > span:last-child')?.textContent?.replace(/\s+/g, ' ').trim()).toBe(
      "Open Men's Singles · Flight A (Won rounds 1 and 2)",
    );
    expect(pages[1].querySelector('.dp-flight')?.textContent).toBe('C');
    expect(el.textContent).toContain('Rahul Kim');
    expect(el.textContent).not.toContain('Other Event');
    // Places still to be decided are blank lines, never "Winner of …"; byes stay.
    expect(el.textContent).not.toContain('Winner of');
    expect(el.textContent).not.toContain('Loser of');
    expect(el.textContent).toContain('Bye');
    expect(el.querySelector('.dp-admin')).toBeNull();
    expect(el.querySelector('.seed')).toBeNull();
    expect(printSpy).toHaveBeenCalled();
  });

  it('prints just the chosen flight', async () => {
    const { el } = await open({ flight: 'c' });
    const pages = el.querySelectorAll('.dp-page');
    expect(pages.length).toBe(1);
    expect(pages[0].querySelector('.dp-flight')?.textContent).toBe('C');
  });

  it('shows seeds only when asked, marked as the admin copy', async () => {
    const { el } = await open({ seeds: '1' });
    expect(el.querySelectorAll('.dp-admin').length).toBe(2);
    expect(el.querySelector('.dp-warn')?.textContent).toContain("don't post it on the boards");
    expect(el.querySelector('.seed')?.textContent?.trim()).toBe('1');
  });

  it('prints a round robin as one grid page', async () => {
    const rr = [match({ stage: 'RR', code: 'RR-1' })];
    const { el } = await open({}, 'RoundRobin', rr);
    expect(el.querySelectorAll('.dp-page').length).toBe(1);
    expect(el.querySelector('.dp-head')?.textContent).toContain('Round robin');
    expect(el.querySelector('.rr-table')?.textContent).toContain('Rahul Kim');
    // No results yet: unplayed cells and the total are blank boxes to write in, not – or 0.
    expect(el.querySelector('.rr-table tbody')?.textContent).not.toContain('–');
    expect(Array.from(el.querySelectorAll('.tot')).map((t) => t.textContent?.trim())).toEqual(['', '']);
  });
});
