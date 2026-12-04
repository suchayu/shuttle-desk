import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { PublishPage } from './publish-page';

const status = (shown: number[]) => ({
  snapshotDir: 'C:/site', gitEnabled: false, shownTournamentIds: shown, paused: false, pendingChanges: false,
  pendingPush: false, lastPublishedAt: null, lastPushedAt: null, lastError: null, nextPublishInSeconds: null,
});

describe('PublishPage', () => {
  it('switches the tournament onto the website and back off', async () => {
    await TestBed.configureTestingModule({
      imports: [PublishPage],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    }).compileComponents();
    const fixture = TestBed.createComponent(PublishPage);
    fixture.componentRef.setInput('id', '3');
    const http = TestBed.inject(HttpTestingController);
    fixture.detectChanges();
    http.expectOne('/api/publish').flush(status([]));
    http.expectOne('/api/tournaments/3').flush({ id: 3, name: 'Cup', startDate: '2026-05-16', endDate: '2026-05-16', venue: '', showOnWebsite: false });
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('not on the website yet');

    (Array.from(el.querySelectorAll('button')).find((b) => b.textContent?.includes('Show on website')) as HTMLButtonElement).click();
    const req = http.expectOne({ method: 'PUT', url: '/api/tournaments/3/website' });
    expect(req.request.body).toEqual({ show: true });
    req.flush({ id: 3, name: 'Cup', startDate: '2026-05-16', endDate: '2026-05-16', venue: '', showOnWebsite: true });
    http.expectOne('/api/publish').flush(status([3]));
    await fixture.whenStable();
    expect(el.textContent).toContain('This tournament is on the website');
    expect(el.textContent).toContain('1 tournament on the website');

    (Array.from(el.querySelectorAll('button')).find((b) => b.textContent?.includes('Hide from website')) as HTMLButtonElement).click();
    expect(http.expectOne({ method: 'PUT', url: '/api/tournaments/3/website' }).request.body).toEqual({ show: false });
  });
});
