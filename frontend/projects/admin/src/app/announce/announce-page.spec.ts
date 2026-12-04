import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { AnnounceView, PlayerName } from 'shared';
import { AnnouncePage } from './announce-page';

const player = (p: Partial<PlayerName>): PlayerName => ({
  key: 'anil tran',
  name: 'Anil Tran',
  club: 'CBA',
  minor: false,
  mode: 'voice',
  sayAs: '',
  hasRecording: false,
  consentBy: null,
  consentRole: null,
  recordedAt: null,
  ...p,
});

const view = (over: Partial<AnnounceView['settings']> = {}, players: PlayerName[] = []): AnnounceView => ({
  settings: {
    speak: true,
    clubs: false,
    twice: true,
    chime: 'tring',
    recordingsAllowed: false,
    recordingsAckBy: null,
    recordingsAckAt: null,
    ...over,
  },
  players: players.length
    ? players
    : [player({}), player({ key: 'siobhan nguyen', name: 'Siobhán Nguyen', minor: true, club: 'MD' })],
  recordingsDeletedAfter: '2026-12-20',
});

async function setup(v: AnnounceView) {
  await TestBed.configureTestingModule({
    imports: [AnnouncePage],
    providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
  }).compileComponents();
  const fixture = TestBed.createComponent(AnnouncePage);
  fixture.componentRef.setInput('id', '4');
  const http = TestBed.inject(HttpTestingController);
  fixture.detectChanges();
  http.expectOne('/api/tournaments/4/announcements').flush(v);
  await fixture.whenStable();
  fixture.detectChanges();
  return { fixture, http, el: fixture.nativeElement as HTMLElement };
}

const button = (el: HTMLElement, text: string) =>
  Array.from(el.querySelectorAll('button')).find((b) => b.textContent?.trim().startsWith(text)) as HTMLButtonElement;

function type(input: HTMLInputElement, value: string) {
  input.value = value;
  input.dispatchEvent(new Event('input'));
}

describe('AnnouncePage', () => {
  it('"Say it as" is the default and first option; Recording is last and off until recordings are allowed', async () => {
    const { el } = await setup(view());
    const modes = Array.from(el.querySelectorAll('.player')[0].querySelectorAll('.mode')) as HTMLButtonElement[];
    expect(modes.map((b) => b.textContent?.trim())).toEqual([
      'Say it as (computer voice)',
      "Don't say my name",
      'Recording (switched off)',
    ]);
    expect(modes[0].classList).toContain('on');
    expect(modes[2].disabled).toBe(true);
    expect(el.textContent).not.toContain('Record name');
  });

  it('saves a "Say it as" spelling and the call settings', async () => {
    const { el, http, fixture } = await setup(view());
    const input = el.querySelector('.say-as') as HTMLInputElement;
    type(input, 'AH-nil TRAN');
    fixture.detectChanges();
    (el.querySelector('.say .primary') as HTMLButtonElement).click();
    const req = http.expectOne({ method: 'PUT', url: '/api/tournaments/4/announcements/player' });
    expect(req.request.body).toEqual({ key: 'anil tran', mode: 'voice', sayAs: 'AH-nil TRAN' });
    req.flush(view({}, [player({ sayAs: 'AH-nil TRAN' })]));

    (el.querySelectorAll('.check input')[2] as HTMLInputElement).click(); // include club names
    fixture.detectChanges();
    button(el, 'Save settings').click();
    const s = http.expectOne({ method: 'PUT', url: '/api/tournaments/4/announcements/settings' });
    expect(s.request.body).toEqual({ speak: true, clubs: true, twice: true, chime: 'tring' });
  });

  it('switching recordings on shows the local-law notice and needs a name and the tick', async () => {
    const { el, http, fixture } = await setup(view());
    button(el, 'Allow voice recordings').click();
    fixture.detectChanges();
    expect(el.querySelector('.notice')?.textContent).toContain('check the local rules');
    expect(el.querySelector('.notice')?.textContent).toContain('BIPA');
    const on = button(el, 'Switch on recordings');
    expect(on.disabled).toBe(true);
    type(el.querySelector('#ack-by') as HTMLInputElement, 'Sam Scorer');
    (el.querySelector('.notice .check input') as HTMLInputElement).click();
    fixture.detectChanges();
    expect(on.disabled).toBe(false);
    on.click();
    const req = http.expectOne({ method: 'PUT', url: '/api/tournaments/4/announcements/recordings' });
    expect(req.request.body).toEqual({ allowed: true, ackBy: 'Sam Scorer', confirmed: true });
  });

  it('recording an under-17 needs a parent or guardian, a name and the consent tick', async () => {
    const { el, fixture } = await setup(view({ recordingsAllowed: true, recordingsAckBy: 'Sam', recordingsAckAt: '2026-12-01T10:00:00Z' }));
    const kid = el.querySelectorAll('.player')[1] as HTMLElement;
    button(kid, 'Record name').click();
    fixture.detectChanges();
    const rec = button(kid, '● Record');
    expect(rec.disabled).toBe(true);
    expect(kid.textContent).toContain('a parent or guardian must agree');
    expect((kid.querySelector('option[value="self"]') as HTMLOptionElement).disabled).toBe(true);
    type(kid.querySelector('.recorder input[type="text"]') as HTMLInputElement, 'Parent Nguyen');
    (kid.querySelector('.recorder .check input') as HTMLInputElement).click();
    fixture.detectChanges();
    expect(rec.disabled).toBe(false);
  });
});
