import { TestBed, ComponentFixture } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { EventView, EventsPage as EventsData } from 'shared';
import { EventsPage } from './events-page';

function ev(partial: Partial<EventView>): EventView {
  return {
    id: 1,
    tournamentId: 4,
    code: 'MS',
    name: "Open Men's Singles",
    ageGroup: 'Open',
    discipline: 'Singles',
    gender: 'Male',
    maxEntries: 64,
    playDate: null,
    custom: false,
    minAge: null,
    underAge: null,
    entries: 0,
    drawLocked: false,
    ageRule: 'open to all ages',
    ...partial,
  };
}

function page(partial: Partial<EventsData> = {}): EventsData {
  return {
    tournament: {
      id: 4,
      name: 'Two-day Cup',
      startDate: '2026-05-16',
      endDate: '2026-05-17',
      venue: '',
      showOnWebsite: false,
    },
    editable: true,
    events: [
      ev({}),
      ev({ id: 2, code: 'BS13', name: 'U13 Boys Singles', ageGroup: 'U13', entries: 5, ageRule: 'players must be under 13' }),
    ],
    available: [{ code: 'WS', name: "Open Women's Singles", ageGroup: 'Open', discipline: 'Singles', gender: 'Female', maxEntries: 64 }],
    ...partial,
  };
}

describe('EventsPage', () => {
  let fixture: ComponentFixture<EventsPage>;
  let http: HttpTestingController;
  let el: HTMLElement;

  async function open(data: EventsData): Promise<void> {
    await TestBed.configureTestingModule({
      imports: [EventsPage],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
    }).compileComponents();
    fixture = TestBed.createComponent(EventsPage);
    fixture.componentRef.setInput('id', '4');
    http = TestBed.inject(HttpTestingController);
    el = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();
    http.expectOne('/api/tournaments/4/events-page').flush(data);
    await fixture.whenStable();
  }

  afterEach(() => http.verify());

  it('lists the events by age group with the two days and the dates', async () => {
    await open(page());
    expect(el.textContent).toContain('16–17 May 2026');
    expect(el.textContent).toContain('Sat 16 May 2026');
    expect(el.textContent).toContain('Sun 17 May 2026');
    expect(el.querySelector('tr[data-code=BS13]')?.textContent).toContain('players must be under 13');
  });

  it('moves an event to the second day', async () => {
    await open(page());
    const select = el.querySelector<HTMLSelectElement>('tr[data-code=BS13] select')!;
    select.value = '2026-05-17';
    select.dispatchEvent(new Event('change'));
    const req = http.expectOne({ method: 'PUT', url: '/api/events/2' });
    expect(req.request.body).toEqual({ maxEntries: 64, playDate: '2026-05-17' });
    req.flush(page());
  });

  it('asks before removing an event that has entries', async () => {
    await open(page());
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(false);
    el.querySelector<HTMLButtonElement>('tr[data-code=BS13] button')!.click();
    expect(confirmSpy).toHaveBeenCalled();
    http.expectNone({ method: 'DELETE' });

    confirmSpy.mockReturnValue(true);
    el.querySelector<HTMLButtonElement>('tr[data-code=BS13] button')!.click();
    const req = http.expectOne((r) => r.method === 'DELETE' && r.url === '/api/events/2');
    expect(req.request.params.get('confirm')).toBe('true');
    req.flush(page());
    confirmSpy.mockRestore();
  });

  it('adds a standard event back and a custom event', async () => {
    await open(page());
    Array.from(el.querySelectorAll<HTMLButtonElement>('.available button'))[0].click();
    const add = http.expectOne({ method: 'POST', url: '/api/tournaments/4/events' });
    expect(add.request.body).toEqual({ code: 'WS' });
    add.flush(page());
    await fixture.whenStable();

    const name = el.querySelector<HTMLInputElement>('#cname')!;
    name.value = 'U11 Boys Singles';
    name.dispatchEvent(new Event('input'));
    const under = el.querySelector<HTMLInputElement>('#cunder')!;
    under.value = '11';
    under.dispatchEvent(new Event('input'));
    // Number boxes give the form a number, not text (this used to break the button silently).
    const limit = el.querySelector<HTMLInputElement>('#climit')!;
    limit.value = '16';
    limit.dispatchEvent(new Event('input'));
    await fixture.whenStable();
    el.querySelector<HTMLFormElement>('form.custom')!.dispatchEvent(new Event('submit'));
    const custom = http.expectOne({ method: 'POST', url: '/api/tournaments/4/events' });
    expect(custom.request.body).toEqual({
      name: 'U11 Boys Singles',
      discipline: 'Singles',
      gender: 'Male',
      minAge: null,
      underAge: 11,
      maxEntries: 16,
      playDate: null,
    });
    custom.flush(page());
    await fixture.whenStable();
    expect(el.querySelector('form.custom [role=status]')?.textContent).toContain('Added U11 Boys Singles');
  });

  it('a custom singles or doubles event can be for both genders (not offered for mixed)', async () => {
    await open(page());
    const name = el.querySelector<HTMLInputElement>('#cname')!;
    name.value = 'U13 Singles';
    name.dispatchEvent(new Event('input'));
    const under = el.querySelector<HTMLInputElement>('#cunder')!;
    under.value = '13';
    under.dispatchEvent(new Event('input'));
    const forSel = el.querySelector<HTMLSelectElement>('#cgender')!;
    expect(Array.from(forSel.options).map((o) => o.textContent?.trim())).toEqual([
      'Men / boys',
      'Women / girls',
      'Both (men and women / boys and girls)',
    ]);
    forSel.value = 'Both';
    forSel.dispatchEvent(new Event('change'));
    await fixture.whenStable();
    el.querySelector<HTMLFormElement>('form.custom')!.dispatchEvent(new Event('submit'));
    const req = http.expectOne({ method: 'POST', url: '/api/tournaments/4/events' });
    expect(req.request.body).toMatchObject({ name: 'U13 Singles', discipline: 'Singles', gender: null, underAge: 13 });
    req.flush(page());
    await fixture.whenStable();

    const type = el.querySelector<HTMLSelectElement>('#cdisc')!;
    type.value = 'Mixed';
    type.dispatchEvent(new Event('change'));
    await fixture.whenStable();
    fixture.detectChanges();
    expect(el.querySelector('#cgender')).toBeNull();
  });

  it('shows a refused custom event next to the form', async () => {
    await open(page());
    const name = el.querySelector<HTMLInputElement>('#cname')!;
    name.value = "Open Men's Singles";
    name.dispatchEvent(new Event('input'));
    await fixture.whenStable();
    el.querySelector<HTMLFormElement>('form.custom')!.dispatchEvent(new Event('submit'));
    http
      .expectOne({ method: 'POST', url: '/api/tournaments/4/events' })
      .flush(
        { error: `There is already an event called "Open Men's Singles".` },
        { status: 400, statusText: 'Bad Request' },
      );
    await fixture.whenStable();
    expect(el.querySelector('form.custom [role=alert]')?.textContent).toContain('already an event');
  });

  it('locks the list from the start date', async () => {
    await open(page({ editable: false }));
    expect(el.querySelector('[role=status]')?.textContent).toContain('event list is locked');
    expect(el.querySelector('tr[data-code=MS] button')).toBeNull();
    expect(el.querySelector('form.custom')).toBeNull();
    expect(el.querySelector<HTMLInputElement>('tr[data-code=MS] input.limit')!.disabled).toBe(true);
  });
});
