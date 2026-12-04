import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { AnnounceView, Chime, NameMode } from 'shared';

/** Spoken court calls: settings, how each name is said, recordings. */
@Injectable({ providedIn: 'root' })
export class AnnounceApi {
  private readonly http = inject(HttpClient);
  private base(tid: number) {
    return `/api/tournaments/${tid}/announcements`;
  }

  view(tid: number): Observable<AnnounceView> {
    return this.http.get<AnnounceView>(this.base(tid));
  }
  saveSettings(tid: number, s: { speak: boolean; clubs: boolean; twice: boolean; chime: Chime }): Observable<AnnounceView> {
    return this.http.put<AnnounceView>(`${this.base(tid)}/settings`, s);
  }
  /** On needs the admin's name and confirmation that the local rules were checked; off deletes all recordings. */
  setRecordingsAllowed(tid: number, allowed: boolean, ackBy = '', confirmed = false): Observable<AnnounceView> {
    return this.http.put<AnnounceView>(`${this.base(tid)}/recordings`, { allowed, ackBy, confirmed });
  }
  savePlayer(tid: number, key: string, mode: NameMode, sayAs: string): Observable<AnnounceView> {
    return this.http.put<AnnounceView>(`${this.base(tid)}/player`, { key, mode, sayAs });
  }
  saveRecording(tid: number, key: string, audio: Blob, consentBy: string, role: 'self' | 'guardian'): Observable<AnnounceView> {
    const params = { key, consentBy, role };
    return this.http.post<AnnounceView>(`${this.base(tid)}/recording`, audio, {
      params,
      headers: { 'Content-Type': audio.type || 'audio/webm' },
    });
  }
  /** URL of a player's recording, for the "Hear" button. */
  recordingUrl(tid: number, key: string): string {
    return `${this.base(tid)}/recording?key=${encodeURIComponent(key)}&t=${Date.now()}`;
  }
  deleteRecording(tid: number, key: string): Observable<AnnounceView> {
    return this.http.delete<AnnounceView>(`${this.base(tid)}/recording`, { params: { key } });
  }
  deleteAllRecordings(tid: number): Observable<AnnounceView> {
    return this.http.delete<AnnounceView>(`${this.base(tid)}/recordings`);
  }
}
