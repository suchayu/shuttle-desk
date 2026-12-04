import { Component, DestroyRef, computed, effect, inject, input, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import {
  AnnounceView,
  CHIMES,
  Chime,
  NAME_MODES,
  NameMode,
  PlayerName,
  englishVoices,
  playChime,
  playClip,
  speak,
} from 'shared';
import { AnnounceApi } from '../api/announce-api';
import { errorMessage } from '../api/error-message';

type Filter = 'all' | 'sayAs' | 'recording' | 'none';

/** Longest recording: a name takes a second or two. */
const RECORD_MS = 5000;

/**
 * Spoken court calls (CLAUDE.md): settings, and for each player how their name is said — "Say it as" with the
 * computer voice (the default), "Don't say my name", or a recording (last; only with consent, and only after
 * the admin has switched recordings on, confirming they checked the local rules). Recordings are deleted after
 * the tournament. Admin only: nothing here is published.
 */
@Component({
  selector: 'app-announce-page',
  imports: [FormsModule, DatePipe],
  templateUrl: './announce-page.html',
  styleUrl: './announce-page.css',
})
export class AnnouncePage {
  private readonly api = inject(AnnounceApi);
  readonly id = input.required<string>();
  private readonly tid = computed(() => Number(this.id()));

  protected readonly modes = NAME_MODES;
  protected readonly chimes = CHIMES;
  protected readonly view = signal<AnnounceView | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly busy = signal(false);
  protected readonly saved = signal<string | null>(null);

  // Settings form
  protected readonly speakOn = signal(true);
  protected readonly clubs = signal(false);
  protected readonly twice = signal(true);
  protected readonly chime = signal<Chime>('tring');

  // Switching recordings on: legal notice + acknowledgment
  protected readonly noticeOpen = signal(false);
  protected readonly ackBy = signal('');
  protected readonly ackChecked = signal(false);
  protected readonly confirmDeleteAll = signal(false);
  protected readonly confirmOff = signal(false);

  // Players
  protected readonly search = signal('');
  protected readonly filter = signal<Filter>('all');
  protected readonly drafts = signal<Record<string, string>>({});
  protected readonly openRecorder = signal<string | null>(null);
  protected readonly consentBy = signal('');
  protected readonly consentRole = signal<'self' | 'guardian'>('self');
  protected readonly consentChecked = signal(false);
  protected readonly recording = signal(false);
  protected readonly recorded = signal<Blob | null>(null);
  protected readonly recordedUrl = signal<string | null>(null);
  private recorder: MediaRecorder | null = null;
  private stream: MediaStream | null = null;

  protected readonly players = computed(() => {
    const q = this.search().trim().toLowerCase();
    const f = this.filter();
    return (this.view()?.players ?? []).filter((p) => {
      if (q && !p.name.toLowerCase().includes(q) && !p.club.toLowerCase().includes(q)) return false;
      if (f === 'sayAs') return p.mode === 'voice' && p.sayAs.trim() !== '';
      if (f === 'recording') return p.hasRecording;
      if (f === 'none') return p.mode === 'none';
      return true;
    });
  });
  protected readonly counts = computed(() => {
    const ps = this.view()?.players ?? [];
    return {
      all: ps.length,
      sayAs: ps.filter((p) => p.mode === 'voice' && p.sayAs.trim() !== '').length,
      recording: ps.filter((p) => p.hasRecording).length,
      none: ps.filter((p) => p.mode === 'none').length,
    };
  });
  protected readonly recordingsAllowed = computed(() => this.view()?.settings.recordingsAllowed ?? false);

  constructor() {
    effect(() => this.load(this.tid()));
    inject(DestroyRef).onDestroy(() => this.closeRecorder());
  }

  private load(tid: number): void {
    this.api.view(tid).subscribe({ next: (v) => this.apply(v, true), error: (e: unknown) => this.fail(e) });
  }

  private apply(v: AnnounceView, resetSettings = false): void {
    this.view.set(v);
    this.error.set(null);
    if (resetSettings) {
      this.speakOn.set(v.settings.speak);
      this.clubs.set(v.settings.clubs);
      this.twice.set(v.settings.twice);
      this.chime.set(v.settings.chime);
    }
  }

  private fail(e: unknown): void {
    this.error.set(errorMessage(e));
    this.busy.set(false);
  }

  private done(message: string, resetSettings = false) {
    return {
      next: (v: AnnounceView) => {
        this.apply(v, resetSettings);
        this.busy.set(false);
        this.saved.set(message);
      },
      error: (e: unknown) => this.fail(e),
    };
  }

  // ---- settings ----
  protected saveSettings(): void {
    this.busy.set(true);
    this.api
      .saveSettings(this.tid(), { speak: this.speakOn(), clubs: this.clubs(), twice: this.twice(), chime: this.chime() })
      .subscribe(this.done('Settings saved.', true));
  }
  protected previewChime(): void {
    void playChime(this.chime());
  }
  protected previewCall(): void {
    const p = this.view()?.players.find((x) => x.mode === 'voice') ?? null;
    const name = p ? this.spokenName(p) : 'Anil Tran';
    const club = this.clubs() && p?.club ? `, ${p.club}` : '';
    void playChime(this.chime()).then(() => speak(`Court 1. Open Men's Singles, Round 1. ${name}${club}, versus Jason Jensen.`, englishVoices()[0]));
  }

  // ---- recordings on/off ----
  protected switchOn(): void {
    this.busy.set(true);
    this.api.setRecordingsAllowed(this.tid(), true, this.ackBy(), this.ackChecked()).subscribe({
      next: (v) => {
        this.apply(v);
        this.busy.set(false);
        this.noticeOpen.set(false);
        this.saved.set('Voice recordings switched on.');
      },
      error: (e: unknown) => this.fail(e),
    });
  }
  protected switchOff(): void {
    this.busy.set(true);
    this.confirmOff.set(false);
    this.closeRecorder();
    this.api.setRecordingsAllowed(this.tid(), false).subscribe(this.done('Voice recordings switched off and deleted.'));
  }
  protected deleteAll(): void {
    this.busy.set(true);
    this.confirmDeleteAll.set(false);
    this.api.deleteAllRecordings(this.tid()).subscribe(this.done('All recordings deleted.'));
  }

  // ---- players ----
  protected spokenName(p: PlayerName): string {
    const d = this.drafts()[p.key];
    const s = (d ?? p.sayAs).trim();
    return s || p.name;
  }
  protected draft(p: PlayerName): string {
    return this.drafts()[p.key] ?? p.sayAs;
  }
  protected setDraft(p: PlayerName, value: string): void {
    this.drafts.update((d) => ({ ...d, [p.key]: value }));
  }
  protected changed(p: PlayerName): boolean {
    const d = this.drafts()[p.key];
    return d !== undefined && d.trim() !== p.sayAs.trim();
  }
  protected hear(p: PlayerName): void {
    if (p.mode === 'recording' && p.hasRecording) void playClip(this.api.recordingUrl(this.tid(), p.key));
    else void speak(this.spokenName(p), englishVoices()[0]);
  }
  protected saveSayAs(p: PlayerName): void {
    this.busy.set(true);
    this.api.savePlayer(this.tid(), p.key, p.mode === 'recording' ? 'recording' : p.mode, this.draft(p)).subscribe({
      next: (v) => {
        this.drafts.update((d) => {
          const rest = { ...d };
          delete rest[p.key];
          return rest;
        });
        this.apply(v);
        this.busy.set(false);
        this.saved.set(`Saved: ${p.name}.`);
      },
      error: (e: unknown) => this.fail(e),
    });
  }
  protected setMode(p: PlayerName, mode: NameMode): void {
    if (mode === 'recording' && !p.hasRecording) {
      this.startRecorderFor(p);
      return;
    }
    this.busy.set(true);
    this.api.savePlayer(this.tid(), p.key, mode, this.draft(p)).subscribe(this.done(`Saved: ${p.name}.`));
  }
  protected modeLabel(p: PlayerName, m: { value: NameMode; label: string }): string {
    if (m.value !== 'recording') return m.label;
    if (p.hasRecording) return 'Recording';
    return this.recordingsAllowed() ? 'Recording (record first)' : 'Recording (switched off)';
  }

  // ---- recorder ----
  protected startRecorderFor(p: PlayerName): void {
    if (!this.recordingsAllowed()) {
      this.error.set('Voice recordings are switched off. Switch them on under “Voice recordings” first.');
      return;
    }
    this.closeRecorder();
    this.openRecorder.set(p.key);
    this.consentBy.set('');
    this.consentRole.set(p.minor ? 'guardian' : 'self');
    this.consentChecked.set(false);
  }
  protected canRecord(p: PlayerName): boolean {
    return (
      this.consentChecked() &&
      this.consentBy().trim() !== '' &&
      (!p.minor || this.consentRole() === 'guardian') &&
      !this.recording()
    );
  }
  protected async record(): Promise<void> {
    this.clearTake();
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      this.error.set('This browser cannot record. Use Edge or Chrome on the laptop.');
      return;
    }
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      this.error.set('No microphone, or the browser was not allowed to use it.');
      return;
    }
    const type = MediaRecorder.isTypeSupported('audio/webm;codecs=opus') ? 'audio/webm;codecs=opus' : '';
    const rec = new MediaRecorder(this.stream, type ? { mimeType: type, audioBitsPerSecond: 32000 } : undefined);
    const parts: Blob[] = [];
    rec.ondataavailable = (e) => parts.push(e.data);
    rec.onstop = () => {
      const blob = new Blob(parts, { type: rec.mimeType || 'audio/webm' });
      this.recorded.set(blob);
      this.recordedUrl.set(URL.createObjectURL(blob));
      this.recording.set(false);
      this.stopStream();
    };
    this.recorder = rec;
    this.recording.set(true);
    rec.start();
    setTimeout(() => this.stopRecording(), RECORD_MS);
  }
  protected stopRecording(): void {
    if (this.recorder && this.recorder.state === 'recording') this.recorder.stop();
  }
  protected playTake(): void {
    const url = this.recordedUrl();
    if (url) void playClip(url);
  }
  protected saveTake(p: PlayerName): void {
    const blob = this.recorded();
    if (!blob) return;
    this.busy.set(true);
    this.api.saveRecording(this.tid(), p.key, blob, this.consentBy().trim(), this.consentRole()).subscribe({
      next: (v) => {
        this.apply(v);
        this.busy.set(false);
        this.saved.set(`Recording saved: ${p.name}.`);
        this.closeRecorder();
      },
      error: (e: unknown) => this.fail(e),
    });
  }
  protected deleteRecording(p: PlayerName): void {
    this.busy.set(true);
    this.api.deleteRecording(this.tid(), p.key).subscribe(this.done(`Recording deleted: ${p.name}.`));
  }
  protected closeRecorder(): void {
    this.stopRecording();
    this.stopStream();
    this.clearTake();
    this.recording.set(false);
    this.openRecorder.set(null);
  }
  private clearTake(): void {
    const url = this.recordedUrl();
    if (url) URL.revokeObjectURL(url);
    this.recordedUrl.set(null);
    this.recorded.set(null);
  }
  private stopStream(): void {
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
  }
}
