import { TestBed, ComponentFixture } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { TournamentsPage } from './tournaments-page';

describe('TournamentsPage', () => {
  let fixture: ComponentFixture<TournamentsPage>;
  let http: HttpTestingController;
  let el: HTMLElement;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [TournamentsPage],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
    }).compileComponents();
    fixture = TestBed.createComponent(TournamentsPage);
    http = TestBed.inject(HttpTestingController);
    el = fixture.nativeElement as HTMLElement;
  });

  afterEach(() => http.verify());

  function type(selector: string, value: string): void {
    const input = el.querySelector<HTMLInputElement>(selector)!;
    input.value = value;
    input.dispatchEvent(new Event('input'));
  }

  it('lists the tournaments from the server', async () => {
    http.expectOne('/api/tournaments').flush([{ id: 1, name: 'Charity 2026', startDate: '2026-05-16', endDate: '2026-05-17', venue: '' }]);
    await fixture.whenStable();
    expect(el.querySelector('.list a')?.textContent).toContain('Charity 2026');
  });

  it('creates a tournament and adds it to the list', async () => {
    http.expectOne('/api/tournaments').flush([]);
    await fixture.whenStable();
    type('#name', '  Charity 2026 ');
    type('#startDate', '2026-05-16');
    el.querySelector<HTMLFormElement>('form')!.dispatchEvent(new Event('submit'));

    const req = http.expectOne({ method: 'POST', url: '/api/tournaments' });
    expect(req.request.body).toEqual({ name: 'Charity 2026', startDate: '2026-05-16', endDate: '2026-05-16', venue: '' });
    req.flush({ id: 7, name: 'Charity 2026', startDate: '2026-05-16', endDate: '2026-05-16', venue: '' });
    await fixture.whenStable();
    expect(el.querySelector('.list a')?.textContent).toContain('Charity 2026');
  });

  it('does not call the server when the name is blank', async () => {
    http.expectOne('/api/tournaments').flush([]);
    await fixture.whenStable();
    type('#name', '   ');
    type('#startDate', '2026-05-16');
    el.querySelector<HTMLFormElement>('form')!.dispatchEvent(new Event('submit'));
    await fixture.whenStable();

    http.expectNone({ method: 'POST', url: '/api/tournaments' });
    expect(el.querySelector('[role=alert]')?.textContent).toContain('Enter a tournament name and start date');
  });

  it('explains when the backend cannot be reached', async () => {
    http.expectOne('/api/tournaments').error(new ProgressEvent('error'), { status: 0 });
    await fixture.whenStable();
    expect(el.querySelector('[role=alert]')?.textContent).toContain('Cannot reach the tournament server');
  });

  const cup = { id: 1, name: 'Charity 2026', startDate: '2026-12-05', endDate: '2026-12-05', venue: 'Gym', showOnWebsite: false };

  function button(label: string): HTMLButtonElement {
    return Array.from(el.querySelectorAll('button')).find((b) => b.textContent?.trim() === label) as HTMLButtonElement;
  }

  it('edits the dates of a tournament', async () => {
    http.expectOne('/api/tournaments').flush([cup]);
    await fixture.whenStable();
    button('Edit').click();
    await fixture.whenStable();
    const end = el.querySelector<HTMLInputElement>('app-tournament-edit-form input[type=date][name=end]')!;
    end.value = '2026-12-06';
    end.dispatchEvent(new Event('input'));
    await fixture.whenStable();
    el.querySelector<HTMLFormElement>('app-tournament-edit-form form')!.dispatchEvent(new Event('submit'));

    const req = http.expectOne({ method: 'PUT', url: '/api/tournaments/1' });
    expect(req.request.body).toEqual({
      name: 'Charity 2026',
      startDate: '2026-12-05',
      endDate: '2026-12-06',
      venue: 'Gym',
      minMatches: null,
    });
    req.flush({ ...cup, endDate: '2026-12-06' });
    await fixture.whenStable();
    expect(el.querySelector('.list')?.textContent).toContain('5–6 Dec 2026');
    expect(el.querySelector('app-tournament-edit-form')).toBeNull();
  });

  it('sets the minimum matches promised, and refuses one out of range', async () => {
    http.expectOne('/api/tournaments').flush([cup]);
    await fixture.whenStable();
    button('Edit').click();
    await fixture.whenStable();
    const min = el.querySelector<HTMLInputElement>('app-tournament-edit-form input[name=minMatches]')!;
    const form = el.querySelector<HTMLFormElement>('app-tournament-edit-form form')!;
    min.value = '12';
    min.dispatchEvent(new Event('input'));
    await fixture.whenStable();
    form.dispatchEvent(new Event('submit'));
    await fixture.whenStable();
    http.expectNone({ method: 'PUT' });
    expect(el.querySelector('app-tournament-edit-form [role=alert]')?.textContent).toContain('1 to 10');

    min.value = '3';
    min.dispatchEvent(new Event('input'));
    await fixture.whenStable();
    form.dispatchEvent(new Event('submit'));
    const req = http.expectOne({ method: 'PUT', url: '/api/tournaments/1' });
    expect(req.request.body.minMatches).toBe(3);
    req.flush({ ...cup, minMatches: 3 });
  });

  it('deletes a tournament only when its name is typed', async () => {
    http.expectOne('/api/tournaments').flush([cup]);
    await fixture.whenStable();
    const promptSpy = vi.spyOn(window, 'prompt').mockReturnValue('wrong name');
    button('Delete').click();
    await fixture.whenStable();
    http.expectNone({ method: 'DELETE' });
    expect(el.querySelector('[role=alert]')?.textContent).toContain('did not match');

    promptSpy.mockReturnValue(' charity 2026 ');
    button('Delete').click();
    const req = http.expectOne((r) => r.method === 'DELETE' && r.url === '/api/tournaments/1');
    expect(req.request.params.get('confirm')).toBe('true');
    req.flush({ deleted: 1 });
    await fixture.whenStable();
    expect(el.querySelector('.list')?.textContent).toContain('No tournaments yet');
    promptSpy.mockRestore();
  });
});
