import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Router, provideRouter, withComponentInputBinding, withRouterConfig } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { routes } from '../app.routes';
import { draw } from '../play/test-data';

const summaries = [10, 11, 12].map((eventId, i) => ({
  eventId,
  code: ['MS', 'WS', 'MD'][i],
  name: ["Open Men's Singles", "Open Women's Singles", "Open Men's Doubles"][i],
  ageGroup: 'Open',
  discipline: 'Singles',
  entries: 9,
  plannedFormat: 'Flights',
  locked: false,
  played: 0,
  total: 0,
}));

describe('Seeding & byes event links', () => {
  it('moves from one event to the next without leaving the page', async () => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter(routes, withComponentInputBinding(), withRouterConfig({ paramsInheritanceStrategy: 'always' })),
      ],
    });
    const http = TestBed.inject(HttpTestingController);
    const router = TestBed.inject(Router);
    const harness = await RouterTestingHarness.create('/tournaments/1/draws');
    http.match('/api/tournaments/1/draws').forEach((r) => r.flush(summaries));
    harness.detectChanges();

    const click = async (name: string) => {
      const link = Array.from(harness.routeNativeElement!.querySelectorAll<HTMLAnchorElement>('a.ev')).find((a) =>
        a.textContent?.includes(name),
      )!;
      link.click();
      await harness.fixture.whenStable();
    };

    await click("Open Men's Singles");
    expect(router.url).toBe('/tournaments/1/draws/10');
    http.match('/api/events/10/draw').forEach((r) => r.flush(draw({ eventId: 10 })));
    http.match('/api/tournaments/1/draws').forEach((r) => r.flush(summaries));
    harness.detectChanges();

    // The bug: the second click used to land on the Tournaments page.
    await click("Open Women's Singles");
    expect(router.url).toBe('/tournaments/1/draws/11');

    await click("Open Men's Doubles");
    expect(router.url).toBe('/tournaments/1/draws/12');
  });
});
