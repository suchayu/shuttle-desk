import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { scoreText } from 'shared';
import { SnapshotStore } from '../data/snapshot-store';
import { PublicEvent, PublicMatch, Snapshot, playersOf, winnerOf } from '../data/snapshot';

export interface PlayerEvent {
  code: string;
  name: string;
  partner: string;
  /** Where the player stands, e.g. "Flight A · Round 2" or "1st in round robin". */
  tag: string;
  tone: 'flight' | 'rr' | 'live' | 'plain';
}

export interface PlayerSummary {
  name: string;
  clubs: string;
  events: PlayerEvent[];
  matches: PublicMatch[];
}

function ordinal(n: number): string {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}

/** The status tag for one player in one event. */
export function eventTag(e: PublicEvent, player: string): Pick<PlayerEvent, 'tag' | 'tone'> {
  const mine = e.matches
    .filter((m) => m.status !== 'Bye' && m.status !== 'Void')
    .filter((m) => [...playersOf(m.a), ...playersOf(m.b)].includes(player))
    .sort((x, y) => x.round - y.round);
  if (e.matches.length === 0) return { tag: 'Draw not made yet', tone: 'plain' };
  if (e.format === 'RoundRobin') {
    const row = e.standings.find((s) => s.names.split(' / ').includes(player));
    if (!row || row.played === 0) return { tag: 'Round robin · not started', tone: 'rr' };
    return { tag: `${ordinal(row.rank)} in round robin`, tone: 'rr' };
  }
  const last = mine[mine.length - 1];
  if (!last) return { tag: 'Waiting for round 1', tone: 'plain' };
  if (last.status !== 'Done') return { tag: last.label, tone: last.status === 'OnCourt' ? 'live' : 'flight' };
  const won = playersOf(winnerOf(last)).includes(player);
  if (last.label.endsWith('3rd place')) return { tag: won ? 'Flight A 3rd place' : 'Flight A 4th place', tone: 'flight' };
  if (won && last.label.endsWith('Final')) return { tag: `Flight ${last.stage} champion`, tone: 'flight' };
  if (!won && last.routeNote.includes('3rd place')) return { tag: 'Plays for 3rd place', tone: 'flight' };
  if (won) return { tag: 'Through to the next round', tone: 'flight' };
  if (last.stage === 'R1') return { tag: 'Moves to Flight C', tone: 'flight' };
  if (last.stage === 'A' && last.round === 2) return { tag: 'Moves to Flight B', tone: 'flight' };
  if (last.stage === 'C' && last.round === 2) return { tag: 'Moves to Flight D', tone: 'flight' };
  return { tag: last.label.endsWith('Final') ? `Flight ${last.stage} runner-up` : `Out of Flight ${last.stage}`, tone: 'plain' };
}

/** Everyone who appears in the data file, with their events and matches. */
export function indexPlayers(d: Snapshot | null): PlayerSummary[] {
  if (!d) return [];
  const byName = new Map<string, PlayerSummary>();
  const get = (name: string, clubs: string) => {
    if (!byName.has(name)) byName.set(name, { name, clubs, events: [], matches: [] });
    return byName.get(name)!;
  };
  for (const e of d.events) {
    for (const x of e.entries) {
      const names = x.names.split(' / ').map((s) => s.trim());
      const clubs = x.clubs.split(' / ');
      names.forEach((n, i) => {
        const partner = names.filter((_, j) => j !== i).join('') || (x.partner === 'requested' ? 'Looking for a partner' : '');
        get(n, clubs[i] ?? clubs[0]).events.push({ code: e.code, name: e.name, partner, ...eventTag(e, n) });
      });
    }
    for (const m of e.matches) {
      if (m.status === 'Bye' || m.status === 'Void') continue;
      [...playersOf(m.a), ...playersOf(m.b)].forEach((n) => byName.get(n)?.matches.push(m));
    }
  }
  return [...byName.values()].sort((a, b) => a.name.localeCompare(b.name));
}

@Component({
  selector: 'app-player-page',
  imports: [RouterLink],
  template: `
    <div class="cols">
      <section class="find">
        <h1>Find a player</h1>
        <label for="q">Type a name</label>
        <input id="q" type="search" [value]="query()" (input)="query.set($any($event.target).value)" placeholder="e.g. Mark Zhang" />
        <ul class="card results">
          @for (p of matches(); track p.name) {
            <li>
              <button type="button" [class.sel]="selected()?.name === p.name" (click)="pick.set(p.name)">
                <span class="name">{{ p.name }}</span>
                <span class="muted small">{{ p.clubs }} · {{ p.events.length }} event{{ p.events.length === 1 ? '' : 's' }}</span>
              </button>
            </li>
          } @empty {
            <li class="empty">No player matches that name.</li>
          }
        </ul>
      </section>
      <section class="profile">
        @if (selected(); as p) {
          <div class="card who">
            <span class="initials">{{ initials(p.name) }}</span>
            <div>
              <h2>{{ p.name }}</h2>
              <span class="muted">{{ p.clubs }} · {{ p.events.length }} event{{ p.events.length === 1 ? '' : 's' }}</span>
            </div>
            @if (onCourt(p); as m) {
              <span class="pill live">Playing now · Court {{ m.court }}</span>
            }
          </div>
          <h3>Events</h3>
          <div class="grid">
            @for (e of p.events; track e.code) {
              <a class="card ev" [routerLink]="['/draws', e.code]" queryParamsHandling="preserve">
                <strong>{{ e.name }}</strong>
                <span class="muted small">{{ e.partner ? (e.partner.startsWith('Looking') ? e.partner : 'with ' + e.partner) : 'Singles' }}</span>
                <span class="etag" [class]="'etag ' + e.tone">{{ e.tag }}</span>
              </a>
            }
          </div>
          <h3>Schedule and results</h3>
          <ol class="list card">
            @for (m of ordered(p); track m.id) {
              <li class="line">
                <span class="when" [class.live]="m.status === 'OnCourt'">{{ when(m) }}</span>
                <span class="what">
                  <strong>{{ m.eventName }} · {{ m.label }}</strong>
                  <span class="muted small">{{ detail(m, p.name) }}</span>
                </span>
              </li>
            } @empty {
              <li class="empty">No matches yet.</li>
            }
          </ol>
        } @else {
          <p class="muted">Search for a player to see their events and matches.</p>
        }
      </section>
    </div>
  `,
  styles: `
    .cols { display: flex; flex-wrap: wrap; gap: 28px; align-items: flex-start; }
    .find { flex: 1 1 300px; display: flex; flex-direction: column; gap: 10px; }
    .profile { flex: 999 1 520px; min-width: 0; display: flex; flex-direction: column; gap: 14px; }
    label { font-size: 14px; font-weight: 600; color: var(--ink-2); }
    input { font: inherit; font-size: 16px; min-height: 48px; padding: 0 14px; border: 1px solid #c7d0cb; border-radius: 10px; }
    .results { list-style: none; margin: 0; padding: 0; max-height: 60vh; overflow: auto; }
    .results button { font: inherit; width: 100%; min-height: 52px; text-align: left; padding: 10px 14px; border: 0; border-bottom: 1px solid #eef1ef; background: #fff; cursor: pointer; display: flex; flex-direction: column; }
    .results button.sel { background: var(--primary-tint); }
    .name { font-weight: 600; }
    .who { display: flex; flex-wrap: wrap; align-items: center; gap: 14px; padding: 18px; }
    .initials { width: 52px; height: 52px; border-radius: 50%; background: var(--primary-tint); color: var(--primary-ink); display: grid; place-items: center; font-weight: 700; font-size: 18px; }
    .who h2 { font-size: 24px; }
    .who .pill { margin-left: auto; }
    h3 { margin: 6px 0 0; font-size: 16px; }
    .ev { padding: 14px; display: flex; flex-direction: column; gap: 4px; text-decoration: none; color: var(--ink); }
    .etag { align-self: flex-start; margin-top: 4px; font-size: 12px; font-weight: 700; padding: 3px 8px; border-radius: 6px; }
    .etag.flight { background: var(--primary-tint); color: var(--primary-ink); }
    .etag.rr { background: var(--info-tint); color: var(--info-ink); }
    .etag.live { background: var(--live-tint); color: var(--live-ink); }
    .etag.plain { background: #eef1ef; color: var(--ink-2); }
    .line { display: flex; gap: 14px; }
    .when { min-width: 80px; font-weight: 700; font-size: 13px; }
    .live { color: var(--live-ink); }
    .what { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
  `,
})
export class PlayerPage {
  private readonly store = inject(SnapshotStore);
  protected readonly query = signal('');
  protected readonly pick = signal<string | null>(null);
  protected readonly players = computed(() => indexPlayers(this.store.data()));
  protected readonly matches = computed(() => {
    const q = this.query().trim().toLowerCase();
    return this.players().filter((p) => !q || p.name.toLowerCase().includes(q)).slice(0, 50);
  });
  protected readonly selected = computed(() => {
    const name = this.pick();
    return this.players().find((p) => p.name === name) ?? (this.matches().length === 1 ? this.matches()[0] : null);
  });

  protected initials(name: string): string {
    return name.split(' ').map((w) => w[0]).join('').slice(0, 3);
  }

  protected onCourt(p: PlayerSummary): PublicMatch | undefined {
    return p.matches.find((m) => m.status === 'OnCourt');
  }

  protected ordered(p: PlayerSummary): PublicMatch[] {
    const rank = { OnCourt: 0, Ready: 1, Waiting: 2, Done: 3, Bye: 4, Void: 5 } as const;
    return [...p.matches].sort((a, b) => rank[a.status] - rank[b.status] || (b.finishedAt ?? '').localeCompare(a.finishedAt ?? ''));
  }

  protected when(m: PublicMatch): string {
    if (m.status === 'OnCourt') return 'Now';
    if (m.status === 'Ready') return 'Next';
    if (m.status === 'Waiting') return 'Later';
    return m.finishedAt ? new Date(m.finishedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '';
  }

  protected detail(m: PublicMatch, name: string): string {
    const mine = playersOf(m.a).includes(name) ? m.a : m.b;
    const other = mine === m.a ? m.b : m.a;
    const vs = other ? `vs ${other.names}` : `vs ${(mine === m.a ? m.bNote : m.aNote) || 'opponent to be decided'}`;
    if (m.status === 'OnCourt') return `${vs} · Court ${m.court}`;
    if (m.status !== 'Done') return vs;
    const won = winnerOf(m) === mine;
    const s = scoreText(m.games, m.walkover);
    return `${won ? 'Won' : 'Lost'} ${vs} · ${s}`;
  }
}
