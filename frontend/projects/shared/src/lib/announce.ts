/** Spoken court calls: models (mirror the backend JSON) and the browser sound helpers used by the admin
 *  Announcements page (preview) and the venue court screen. Admin-only data never reaches the public website. */

export type Chime = 'tring' | 'dingdong' | 'airport' | 'none';
export type NameMode = 'voice' | 'none' | 'recording';

export interface AnnounceSettings {
  speak: boolean;
  clubs: boolean;
  twice: boolean;
  chime: Chime;
  recordingsAllowed: boolean;
  recordingsAckBy: string | null;
  recordingsAckAt: string | null;
}

/** A player on the Announcements page (admin only). */
export interface PlayerName {
  key: string;
  name: string;
  club: string;
  /** Under 17 on the first day: a recording needs a parent or guardian's consent. */
  minor: boolean;
  mode: NameMode;
  sayAs: string;
  hasRecording: boolean;
  consentBy: string | null;
  consentRole: 'self' | 'guardian' | null;
  recordedAt: string | null;
}

export interface AnnounceView {
  settings: AnnounceSettings;
  players: PlayerName[];
  /** Recordings are deleted automatically after this day. */
  recordingsDeletedAfter: string;
}

/** One part of a call: shown as `text`, spoken as `say`, or played from `clip` (a URL relative to the site). */
export interface SpeechSegment {
  text: string;
  say: string;
  clip?: string;
}

export interface CallSpeech {
  segments: SpeechSegment[];
  hideNames: boolean;
}

/** "speech" in the laptop's live court-screen data (never in the website files). */
export interface ScreenSpeech {
  speak: boolean;
  twice: boolean;
  chime: Chime;
  calls: Record<string, CallSpeech>;
}

/** Options in the order the admin sees them: "Say it as" (the default) first, a recording last. */
export const NAME_MODES: { value: NameMode; label: string }[] = [
  { value: 'voice', label: 'Say it as (computer voice)' },
  { value: 'none', label: "Don't say my name" },
  { value: 'recording', label: 'Recording' },
];

export const CHIMES: { value: Chime; label: string }[] = [
  { value: 'tring', label: 'Tring-tring (bell)' },
  { value: 'dingdong', label: 'Ding-dong' },
  { value: 'airport', label: 'Airport chime' },
  { value: 'none', label: 'No chime' },
];

type AudioCtx = typeof AudioContext;

/** Plays a chime made in the browser (no sound files). Resolves when it has finished. */
export function playChime(kind: Chime): Promise<void> {
  if (kind === 'none') return Promise.resolve();
  const Ctx: AudioCtx | undefined =
    typeof window === 'undefined'
      ? undefined
      : (window.AudioContext ?? (window as unknown as { webkitAudioContext?: AudioCtx }).webkitAudioContext);
  if (!Ctx) return Promise.resolve();
  try {
    const ctx = new Ctx();
    const t0 = ctx.currentTime + 0.05;
    const tone = (freq: number, start: number, length: number, volume = 0.22, type: OscillatorType = 'sine') => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = type;
      o.frequency.value = freq;
      o.connect(g);
      g.connect(ctx.destination);
      g.gain.setValueAtTime(0.0001, start);
      g.gain.exponentialRampToValueAtTime(volume, start + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, start + length);
      o.start(start);
      o.stop(start + length + 0.05);
    };
    let total: number;
    if (kind === 'tring') {
      // An old telephone bell: two rings, each a fast hammer on two bell tones.
      for (const ring of [0, 0.75]) {
        for (let i = 0; i < 12; i++) {
          const t = t0 + ring + i * 0.042;
          tone(1250, t, 0.08, 0.12, 'triangle');
          tone(1650, t + 0.02, 0.08, 0.08, 'triangle');
        }
      }
      total = 1.4;
    } else if (kind === 'dingdong') {
      tone(784, t0, 1.1, 0.25);
      tone(622, t0 + 0.55, 1.4, 0.25);
      total = 2.0;
    } else {
      // Airport: three soft rising notes.
      [523, 659, 784].forEach((f, i) => tone(f, t0 + i * 0.38, 1.0, 0.2));
      total = 1.9;
    }
    return new Promise((res) =>
      setTimeout(() => {
        void ctx.close();
        res();
      }, total * 1000),
    );
  } catch {
    return Promise.resolve();
  }
}

/** English voices on this device, the most natural-sounding first. */
export function englishVoices(): SpeechSynthesisVoice[] {
  if (typeof speechSynthesis === 'undefined') return [];
  const score = (v: SpeechSynthesisVoice) =>
    (/natural|neural|online/i.test(v.name) ? 0 : 2) + (v.lang.startsWith('en-') ? 0 : 1);
  return speechSynthesis
    .getVoices()
    .filter((v) => v.lang.toLowerCase().startsWith('en'))
    .sort((a, b) => score(a) - score(b));
}

/** Says one piece of text; resolves when done (or at once if the browser has no voice). */
export function speak(text: string, voice?: SpeechSynthesisVoice | null, rate = 0.95): Promise<void> {
  if (typeof speechSynthesis === 'undefined' || typeof SpeechSynthesisUtterance === 'undefined') return Promise.resolve();
  return new Promise((res) => {
    const u = new SpeechSynthesisUtterance(text);
    if (voice) u.voice = voice;
    u.rate = rate;
    u.onend = () => res();
    u.onerror = () => res();
    speechSynthesis.speak(u);
  });
}

/** Plays a recording; resolves when it ends or fails. */
export function playClip(url: string): Promise<boolean> {
  if (typeof Audio === 'undefined') return Promise.resolve(false);
  return new Promise((res) => {
    const a = new Audio(url);
    a.onended = () => res(true);
    a.onerror = () => res(false);
    a.play().catch(() => res(false));
  });
}

/** A call being spoken; `stop()` silences it. */
export interface CallPlayback {
  done: Promise<void>;
  stop: () => void;
}

/** Chime, then each segment (recording or voice), once or twice. `onSegment(i)` lights the part being said;
 *  -1 when finished. If a recording can't play, its "say it as" text is spoken instead. */
export function playCall(
  segments: SpeechSegment[],
  opts: { chime: Chime; twice: boolean; voice?: SpeechSynthesisVoice | null; clipBase?: string },
  onSegment: (i: number) => void = () => undefined,
): CallPlayback {
  let stopped = false;
  const run = async () => {
    await playChime(opts.chime);
    for (let round = 0; round < (opts.twice ? 2 : 1) && !stopped; round++) {
      if (round > 0) await new Promise((r) => setTimeout(r, 700));
      for (let i = 0; i < segments.length && !stopped; i++) {
        onSegment(i);
        const s = segments[i];
        const played = s.clip ? await playClip((opts.clipBase ?? '') + s.clip) : false;
        if (!played && !stopped) await speak(s.say, opts.voice);
      }
    }
    onSegment(-1);
  };
  return {
    done: run(),
    stop: () => {
      stopped = true;
      if (typeof speechSynthesis !== 'undefined') speechSynthesis.cancel();
    },
  };
}
