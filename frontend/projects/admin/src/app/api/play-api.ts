import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import {
  ChangeView,
  DeskView,
  DrawSummary,
  EventDrawView,
  Game,
  MatchView,
  PublishStatus,
  SideName,
} from 'shared';

/** Draws, results desk, draw edits and publishing. */
@Injectable({ providedIn: 'root' })
export class PlayApi {
  private readonly http = inject(HttpClient);

  // ---- draws ----
  draws(tid: number): Observable<DrawSummary[]> {
    return this.http.get<DrawSummary[]>(`/api/tournaments/${tid}/draws`);
  }
  eventDraw(eventId: number): Observable<EventDrawView> {
    return this.http.get<EventDrawView>(`/api/events/${eventId}/draw`);
  }
  saveSeeding(eventId: number, order: number[], byes: number[]): Observable<EventDrawView> {
    return this.http.put<EventDrawView>(`/api/events/${eventId}/seeding`, { order, byes });
  }
  autoSeed(eventId: number): Observable<EventDrawView> {
    return this.http.post<EventDrawView>(`/api/events/${eventId}/seeding/auto`, {});
  }
  setFormat(eventId: number, games: number, points: number, extension: boolean): Observable<EventDrawView> {
    return this.http.put<EventDrawView>(`/api/events/${eventId}/format`, { games, points, extension });
  }
  lock(eventId: number): Observable<EventDrawView> {
    return this.http.post<EventDrawView>(`/api/events/${eventId}/lock`, {});
  }
  unlock(eventId: number): Observable<EventDrawView> {
    return this.http.post<EventDrawView>(`/api/events/${eventId}/unlock`, {});
  }

  // ---- results desk ----
  desk(tid: number): Observable<DeskView> {
    return this.http.get<DeskView>(`/api/tournaments/${tid}/desk`);
  }
  setCourts(tid: number, count: number): Observable<DeskView> {
    return this.http.put<DeskView>(`/api/tournaments/${tid}/courts`, { count });
  }
  matches(tid: number, ids?: number[]): Observable<MatchView[]> {
    const params: Record<string, string> = ids ? { ids: ids.join(',') } : {};
    return this.http.get<MatchView[]>(`/api/tournaments/${tid}/matches`, { params });
  }
  call(matchId: number, court: number): Observable<MatchView> {
    return this.http.post<MatchView>(`/api/matches/${matchId}/call`, { court });
  }
  /** Moves a match that is on court to another free court. */
  moveCourt(matchId: number, court: number): Observable<MatchView> {
    return this.http.post<MatchView>(`/api/matches/${matchId}/move`, { court });
  }
  /** Marks a court "Not in action" (or back in action). */
  setCourtOff(tid: number, court: number, off: boolean): Observable<DeskView> {
    return this.http.put<DeskView>(`/api/tournaments/${tid}/courts/${court}/off`, { off });
  }
  /** "Ready now" (skip the rest) or ready in `minutes` from now (earlier or later) for one player. */
  adjustRest(tid: number, playerId: number, readyNow: boolean, minutes = 10): Observable<DeskView> {
    return this.http.post<DeskView>(`/api/tournaments/${tid}/rest`, { playerId, readyNow, minutes });
  }
  setDeskSettings(tid: number, restAdultMinutes: number, restJuniorMinutes: number, announceSeconds: number): Observable<DeskView> {
    return this.http.put<DeskView>(`/api/tournaments/${tid}/desk-settings`, { restAdultMinutes, restJuniorMinutes, announceSeconds });
  }
  uncall(matchId: number): Observable<MatchView> {
    return this.http.post<MatchView>(`/api/matches/${matchId}/uncall`, {});
  }
  result(matchId: number, games: Game[]): Observable<MatchView> {
    return this.http.post<MatchView>(`/api/matches/${matchId}/result`, { games });
  }

  // ---- edits at any time ----
  previewCorrection(matchId: number, games: Game[]): Observable<string[]> {
    return this.http.post<string[]>(`/api/matches/${matchId}/correct/preview`, { games });
  }
  correct(matchId: number, games: Game[], reason: string): Observable<MatchView> {
    return this.http.post<MatchView>(`/api/matches/${matchId}/correct`, { games, reason });
  }
  walkover(matchId: number, winner: SideName, reason: string): Observable<MatchView> {
    return this.http.post<MatchView>(`/api/matches/${matchId}/walkover`, { winner, reason });
  }
  swap(matchA: number, sideA: SideName, matchB: number, sideB: SideName, reason: string): Observable<unknown> {
    return this.http.post(`/api/matches/swap`, { matchA, sideA, matchB, sideB, reason });
  }
  replace(matchId: number, side: SideName, entryId: number, reason: string): Observable<MatchView> {
    return this.http.post<MatchView>(`/api/matches/${matchId}/replace`, { side, entryId, reason });
  }
  /** Gives the known player a bye: the place still waiting for a player is left empty. */
  giveBye(matchId: number, side: SideName, reason: string): Observable<MatchView> {
    return this.http.post<MatchView>(`/api/matches/${matchId}/bye`, { side, reason });
  }
  /** Undoes a bye the admin gave: the place is filled from the draw again. */
  restoreSide(matchId: number, side: SideName, reason: string): Observable<MatchView> {
    return this.http.post<MatchView>(`/api/matches/${matchId}/restore`, { side, reason });
  }
  /** What undoing a played result would change. */
  previewUndo(matchId: number): Observable<string[]> {
    return this.http.post<string[]>(`/api/matches/${matchId}/undo/preview`, {});
  }
  /** Back to not played. */
  undoResult(matchId: number, reason: string): Observable<MatchView> {
    return this.http.post<MatchView>(`/api/matches/${matchId}/undo`, { reason });
  }
  /** Undo a replacement from the wait list: the original player is back. */
  restoreOriginal(matchId: number, side: SideName, reason: string): Observable<MatchView> {
    return this.http.post<MatchView>(`/api/matches/${matchId}/original`, { side, reason });
  }
  /** Bring a withdrawn player back into a round robin. */
  restoreEntry(entryId: number, reason: string, undoWalkovers: boolean): Observable<unknown> {
    return this.http.post(`/api/entries/${entryId}/restore`, { reason, undoWalkovers });
  }
  withdraw(entryId: number, reason: string): Observable<unknown> {
    return this.http.post(`/api/entries/${entryId}/withdraw`, { reason });
  }
  changes(tid: number): Observable<ChangeView[]> {
    return this.http.get<ChangeView[]>(`/api/tournaments/${tid}/changes`);
  }

  // ---- publishing ----
  publishStatus(): Observable<PublishStatus> {
    return this.http.get<PublishStatus>('/api/publish');
  }
  publishNow(): Observable<PublishStatus> {
    return this.http.post<PublishStatus>('/api/publish/now', {});
  }
  setPaused(paused: boolean): Observable<PublishStatus> {
    return this.http.put<PublishStatus>('/api/publish/paused', { paused });
  }
}
