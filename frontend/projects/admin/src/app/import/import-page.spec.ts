import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { ImportView, Issue } from 'shared';
import { ImportPage } from './import-page';

function issue(partial: Partial<Issue>): Issue {
  return {
    key: 'age:BS13:noah garcia',
    severity: 'MustFix',
    kind: 'Too old for age group',
    where: 'U13 Boys Singles',
    message: 'Noah Garcia is 14 on tournament day.',
    actions: [
      { id: 'move:BS17', label: 'Move to U17 Boys Singles' },
      { id: 'allow', label: 'Allow anyway' },
    ],
    resolution: null,
    resolutionLabel: null,
    open: true,
    ...partial,
  };
}

function view(issues: Issue[]): ImportView {
  return {
    summary: {
      fileName: 'test.csv',
      importedAt: '2026-11-27T14:12:00Z',
      registrations: 96,
      blankRows: 3,
      unknownColumns: [],
      badRows: [],
    },
    issues,
    entries: 120,
    hidden: issues.filter((i) => i.open && i.severity === 'MustFix').length,
  };
}

describe('ImportPage', () => {
  let fixture: ComponentFixture<ImportPage>;
  let http: HttpTestingController;
  let el: HTMLElement;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [ImportPage],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
    }).compileComponents();
    fixture = TestBed.createComponent(ImportPage);
    fixture.componentRef.setInput('id', '1');
    http = TestBed.inject(HttpTestingController);
    el = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();
  });

  /** The page also counts events from the entries list after each change. */
  function flushEntries(): void {
    http.match('/api/tournaments/1/entries').forEach((r) =>
      r.flush([{ eventId: 1, entries: [{ hidden: false }] }, { eventId: 2, entries: [] }]),
    );
  }

  it('shows open problems with their options, must-fix first, and the prototype summary', async () => {
    http.expectOne('/api/tournaments/1/import').flush(
      view([
        issue({ key: 'level:x', severity: 'Check', kind: 'Skill level missing', actions: [{ id: 'keep', label: 'Keep C' }] }),
        issue({}),
      ]),
    );
    flushEntries();
    await fixture.whenStable();
    const cards = el.querySelectorAll('.issue');
    expect(cards.length).toBe(2);
    expect(cards[0].textContent).toContain('Too old for age group');
    expect(cards[0].querySelector('button')?.textContent).toContain('Move to U17 Boys Singles');
    expect(el.querySelector('h1')?.textContent).toContain('Import registrations');
    expect(el.querySelector('.stats')?.textContent).toContain('Events');
    expect(el.textContent).toContain('1 must-fix problem left');
  });

  it('sends the chosen action; the decision appears under Resolved with an Undo button', async () => {
    http.expectOne('/api/tournaments/1/import').flush(view([issue({})]));
    flushEntries();
    await fixture.whenStable();
    el.querySelector<HTMLButtonElement>('.issue button')!.click();

    const req = http.expectOne({ method: 'POST', url: '/api/tournaments/1/import/decisions' });
    expect(req.request.body).toEqual({ issueKey: 'age:BS13:noah garcia', action: 'move:BS17' });
    req.flush(view([issue({ resolution: 'move:BS17', resolutionLabel: 'Move to U17 Boys Singles', open: false })]));
    flushEntries();
    await fixture.whenStable();

    expect(el.querySelectorAll('.issue').length).toBe(0); // gone from "To review"
    const filters = Array.from(el.querySelectorAll('.pills button')) as HTMLButtonElement[];
    expect(filters.map((b) => b.textContent?.trim())).toEqual(['To review (0)', 'Resolved (1)']);
    filters[1].click();
    await fixture.whenStable();
    expect(el.querySelector('.decided')?.textContent).toContain('Move to U17 Boys Singles');
    expect(el.textContent).toContain('All must-fix problems are resolved');
  });

  it('publishes from the Publish entries card', async () => {
    http.expectOne('/api/tournaments/1/import').flush(view([]));
    flushEntries();
    await fixture.whenStable();
    const btn = Array.from(el.querySelectorAll('button')).find((b) => b.textContent?.includes('Publish to website'))!;
    btn.click();
    http.expectOne({ method: 'POST', url: '/api/publish/now' }).flush({ lastPublishedAt: '2026-05-16T14:41:00Z' });
    await fixture.whenStable();
    expect(el.textContent).toContain('Published');
  });

  it('shows the server message when a decision is refused', async () => {
    http.expectOne('/api/tournaments/1/import').flush(view([issue({})]));
    flushEntries();
    await fixture.whenStable();
    el.querySelector<HTMLButtonElement>('.issue button')!.click();
    http
      .expectOne('/api/tournaments/1/import/decisions')
      .flush({ error: 'That problem no longer exists. Reload the page.' }, { status: 400, statusText: 'Bad' });
    await fixture.whenStable();
    expect(el.querySelector('[role=alert]')?.textContent).toContain('no longer exists');
  });

  it('explains what to do before the first import', async () => {
    http.expectOne('/api/tournaments/1/import').flush({ summary: null, issues: [], entries: 0, hidden: 0 });
    flushEntries();
    await fixture.whenStable();
    expect(el.textContent).toContain('No registrations imported yet');
  });
});
