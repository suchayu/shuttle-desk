import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter, Router } from '@angular/router';
import { Component } from '@angular/core';
import { App } from './app';

@Component({ template: '' })
class Blank {}

describe('App header', () => {
  let http: HttpTestingController;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([
          { path: '', component: Blank },
          { path: 'tournaments/:id/import', component: Blank },
        ]),
      ],
    }).compileComponents();
    http = TestBed.inject(HttpTestingController);
  });

  it('shows the ADMIN badge and only "Tournaments" outside a tournament', async () => {
    const fixture = TestBed.createComponent(App);
    await TestBed.inject(Router).navigateByUrl('/');
    http.expectOne('/api/publish').flush({});
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('.badge')?.textContent).toContain('ADMIN');
    expect(el.querySelector('.desk')?.textContent).toContain('Tournament desk');
    expect(Array.from(el.querySelectorAll('nav a')).map((a) => a.textContent?.trim())).toEqual(['Tournaments']);
    expect(el.querySelector('.which')).toBeNull(); // no tournament open yet
  });

  it('warns when the open tournament is not on the website', async () => {
    const fixture = TestBed.createComponent(App);
    http.expectOne('/api/publish').flush({
      snapshotDir: 'x', gitEnabled: false, shownTournamentIds: [2], paused: false, pendingChanges: false, pendingPush: false,
      lastPublishedAt: null, lastPushedAt: null, lastError: null, nextPublishInSeconds: null,
    });
    await TestBed.inject(Router).navigateByUrl('/tournaments/1/import');
    await fixture.whenStable();
    http.expectOne('/api/tournaments/1').flush({ id: 1, name: 'Test', startDate: '2026-05-16', endDate: '2026-05-16', venue: '', showOnWebsite: false });
    await fixture.whenStable();
    const status = (fixture.nativeElement as HTMLElement).querySelector('.status');
    expect(status?.textContent).toContain('not on the website');
    expect(status?.querySelector('.dot')?.classList).toContain('warn');
  });

  it('shows the prototype menu and publish status inside a tournament', async () => {
    const fixture = TestBed.createComponent(App);
    http.expectOne('/api/publish').flush({
      snapshotDir: 'x', gitEnabled: false, shownTournamentIds: [1], paused: false, pendingChanges: false, pendingPush: false,
      lastPublishedAt: '2026-05-16T14:41:00Z', lastPushedAt: null, lastError: null, nextPublishInSeconds: null,
    });
    await TestBed.inject(Router).navigateByUrl('/tournaments/1/import');
    await fixture.whenStable();
    http.expectOne('/api/tournaments/1').flush({ id: 1, name: 'Red Cross Charity 2026', startDate: '2026-05-16', endDate: '2026-05-16', venue: '' });
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    const links = Array.from(el.querySelectorAll('nav a')).map((a) => a.textContent?.trim());
    expect(links).toEqual(['Events', 'Import & fix', 'Seeding & byes', 'Edit draw', 'Scoring desk',
      'Announcements', 'View public site ↗', 'Court screen ↗']);
    expect(el.querySelector('.status')?.textContent).toContain('Saved on this laptop · published');
    expect(el.querySelector('.which')?.textContent).toContain('Red Cross Charity 2026');
    expect(el.querySelector('.which')?.getAttribute('href')).toBe('/');
  });
});
