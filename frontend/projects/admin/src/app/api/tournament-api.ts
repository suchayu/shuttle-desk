import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import {
  CheckInList,
  CustomEventInput,
  EventChange,
  EventsPage,
  EventEntries,
  ImportView,
  NewTournament,
  Tournament,
  TournamentEvent,
} from 'shared';

/** Calls the backend on the same laptop. In development /api is proxied to localhost:8080. */
@Injectable({ providedIn: 'root' })
export class TournamentApi {
  private readonly http = inject(HttpClient);

  list(): Observable<Tournament[]> {
    return this.http.get<Tournament[]>('/api/tournaments');
  }

  get(id: number): Observable<Tournament> {
    return this.http.get<Tournament>(`/api/tournaments/${id}`);
  }

  create(input: NewTournament): Observable<Tournament> {
    return this.http.post<Tournament>('/api/tournaments', input);
  }

  update(id: number, input: NewTournament): Observable<Tournament> {
    return this.http.put<Tournament>(`/api/tournaments/${id}`, input);
  }

  /** Deletes the tournament and everything in it (events, registrations, draws, results). */
  delete(id: number): Observable<unknown> {
    return this.http.delete(`/api/tournaments/${id}`, { params: { confirm: true } });
  }

  /** Lists or hides the tournament in the public website's tournament picker. */
  setShowOnWebsite(id: number, show: boolean): Observable<Tournament> {
    return this.http.put<Tournament>(`/api/tournaments/${id}/website`, { show });
  }

  events(tournamentId: number): Observable<TournamentEvent[]> {
    return this.http.get<TournamentEvent[]>(`/api/tournaments/${tournamentId}/events`);
  }

  // ---- events (editable until the start date) ----

  eventsPage(tournamentId: number): Observable<EventsPage> {
    return this.http.get<EventsPage>(`/api/tournaments/${tournamentId}/events-page`);
  }

  addStandardEvent(tournamentId: number, code: string): Observable<EventsPage> {
    return this.http.post<EventsPage>(`/api/tournaments/${tournamentId}/events`, { code });
  }

  addCustomEvent(tournamentId: number, input: CustomEventInput): Observable<EventsPage> {
    return this.http.post<EventsPage>(`/api/tournaments/${tournamentId}/events`, input);
  }

  updateEvent(eventId: number, change: EventChange): Observable<EventsPage> {
    return this.http.put<EventsPage>(`/api/events/${eventId}`, change);
  }

  /** Removing an event with entries needs confirm = true (its entries are deleted). */
  removeEvent(eventId: number, confirm: boolean): Observable<EventsPage> {
    return this.http.delete<EventsPage>(`/api/events/${eventId}`, { params: { confirm } });
  }

  /** Players playing on a day, alphabetical by last name. */
  checkIn(tournamentId: number, day?: string): Observable<CheckInList> {
    return this.http.get<CheckInList>(`/api/tournaments/${tournamentId}/checkin`, day ? { params: { day } } : {});
  }

  // ---- registration import ----

  importView(tournamentId: number): Observable<ImportView> {
    return this.http.get<ImportView>(`/api/tournaments/${tournamentId}/import`);
  }

  importCsv(tournamentId: number, fileName: string, csv: string): Observable<ImportView> {
    return this.http.post<ImportView>(`/api/tournaments/${tournamentId}/import`, csv, {
      params: { file: fileName },
      headers: { 'Content-Type': 'text/csv' },
    });
  }

  decide(tournamentId: number, issueKey: string, action: string): Observable<ImportView> {
    return this.http.post<ImportView>(`/api/tournaments/${tournamentId}/import/decisions`, {
      issueKey,
      action,
    });
  }

  undo(tournamentId: number, issueKey: string): Observable<ImportView> {
    return this.http.delete<ImportView>(`/api/tournaments/${tournamentId}/import/decisions`, {
      body: { issueKey },
    });
  }

  entries(tournamentId: number): Observable<EventEntries[]> {
    return this.http.get<EventEntries[]>(`/api/tournaments/${tournamentId}/entries`);
  }
}
