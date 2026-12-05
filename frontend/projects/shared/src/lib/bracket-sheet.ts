import { Component, computed, input, output } from '@angular/core';
import { SheetColumn } from './sheets';
import { dotColors, dotsText, isShort } from './played';

const GAP = 26;
const TOP = 18;
/** Print: the page area a fitted sheet fills (A4 landscape less the title line), in CSS px; only its shape matters. */
const FIT_BOX = { w: 1047, h: 670 };

interface Line { x1: number; x2: number; y: number; champ: boolean }
interface Label {
  x: number;
  y: number;
  name: string;
  club: string;
  seed?: number;
  bold: boolean;
  quiet: boolean;
  /** Admin pick mode: the match and side this player is in. */
  code?: string;
  side?: 'A' | 'B';
  pickable: boolean;
  /** Print: the club on its own small line under the name (long doubles names), so columns stay narrow. */
  clubBelow: boolean;
  /** Admin: matches-played dots at the end of the line (red, yellow, green), with "+N" / "out" after them. */
  dots?: { cx: number; cy: number; color: string; filled: boolean }[];
  dotsTag?: { x: number; y: number; text: string; out: boolean };
  dotsTitle?: string;
}
interface Note { x: number; y: number; text: string; live: boolean; end: boolean }
interface Pair {
  code: string;
  x: number;
  y: number;
  w: number;
  h: number;
  tagX: number;
  tagY: number;
  tag: string;
  tagClass: string;
  caption: string;
  captionY: number;
  selected: boolean;
  impact: boolean;
}

const DOT_COLORS = { r: '#dc2626', y: '#eab308', g: '#16a34a' } as const;

const TAGS: Record<string, [string, string]> = {
  Done: ['PLAYED', 'played'],
  Ready: ['READY', 'ready'],
  Bye: ['BYE', 'bye'],
  Void: ['—', 'bye'],
};

/**
 * One flight drawn like an Excel bracket sheet: names on lines, a bracket joining each pair, rounds left to
 * right ending on the champion's line. Wide brackets scroll sideways inside their own box.
 *
 * With `interactive` (admin Edit draw) each match can be clicked, shows its status, code and score, and the
 * selected match and the matches a correction would change are marked.
 */
@Component({
  selector: 'lib-bracket-sheet',
  template: `
    <div class="scroll" [class.fit]="fit()">
      <svg class="sheet" [attr.width]="fit() ? null : layout().w" [attr.height]="fit() ? null : layout().h"
        [attr.viewBox]="'0 0 ' + layout().w + ' ' + layout().h" preserveAspectRatio="xMinYMin meet"
        [style.max-width.px]="fit() ? layout().w * maxGrow : null" [style.max-height.px]="fit() ? layout().h * maxGrow : null"
        role="img" [attr.aria-label]="label()">
        @for (h of layout().heads; track $index) {
          <text class="head" [attr.x]="h.x" y="11">{{ h.text }}</text>
        }
        @for (p of layout().pairs; track p.code) {
          <rect class="pair" [class.sel]="p.selected" [class.impact]="p.impact" [attr.x]="p.x" [attr.y]="p.y" [attr.width]="p.w"
            [attr.height]="p.h" rx="8" (click)="matchClick.emit(p.code)">
            <title>{{ p.code }} — click to edit</title>
          </rect>
        }
        @for (p of layout().paths; track $index) {
          <path class="join" [attr.d]="p" />
        }
        @for (l of layout().lines; track $index) {
          <line [class]="l.champ ? 'champ' : 'slot'" [attr.x1]="l.x1" [attr.x2]="l.x2" [attr.y1]="l.y" [attr.y2]="l.y"
            [style.stroke]="l.champ ? color() : null" />
        }
        @for (t of layout().labels; track $index) {
          <text class="name" [class.bold]="t.bold" [class.quiet]="t.quiet" [class.pickable]="t.pickable" [attr.x]="t.x" [attr.y]="t.y"
            (click)="onName($event, t)">
            @if (t.seed) {
              <tspan class="seed">{{ t.seed }}&#160;</tspan>
            }{{ t.name }}@if (t.club && !t.clubBelow) {
              <tspan class="club">&#160;{{ t.club }}</tspan>
            }
          </text>
          @if (t.club && t.clubBelow) {
            <text class="club" [attr.x]="t.x" [attr.y]="t.y + 13">{{ t.club }}</text>
          }
          @if (t.dots) {
            <g class="dots" role="img" [attr.aria-label]="t.dotsTitle">
              <title>{{ t.dotsTitle }}</title>
              @for (d of t.dots; track $index) {
                <circle [attr.cx]="d.cx" [attr.cy]="d.cy" r="4.5" [attr.stroke]="d.color" [attr.fill]="d.filled ? d.color : 'none'"
                  [attr.opacity]="d.filled ? 1 : 0.45" stroke-width="1.5" />
              }
              @if (t.dotsTag; as g) {
                <text class="dots-tag" [class.out]="g.out" [attr.x]="g.x" [attr.y]="g.y">{{ g.text }}</text>
              }
            </g>
          }
        }
        @for (n of layout().notes; track $index) {
          <text class="note" [class.live]="n.live" [attr.x]="n.x" [attr.y]="n.y" [attr.text-anchor]="n.end ? 'end' : null">{{ n.text }}</text>
        }
        @for (p of layout().pairs; track p.code) {
          <text class="tag" [class]="'tag ' + p.tagClass" [attr.x]="p.tagX" [attr.y]="p.tagY" text-anchor="end">{{ p.tag }}</text>
          <text class="caption" [attr.x]="p.x + 6" [attr.y]="p.captionY">{{ p.caption }}</text>
        }
      </svg>
    </div>
  `,
  styles: `
    :host { display: block; }
    .scroll { overflow-x: auto; }
    .sheet { display: block; font-family: Inter, system-ui, sans-serif; }
    .head { font-size: 12px; font-weight: 600; fill: var(--muted, #5a6660); }
    .slot { stroke: var(--sheet-line, #9aa7a1); stroke-width: 1.2; }
    .champ { stroke-width: 2.5; }
    .join { fill: none; stroke: var(--sheet-line, #9aa7a1); stroke-width: 1.2; }
    .name { font-size: 13px; font-weight: 500; fill: var(--ink, #15201b); }
    .name.bold { font-weight: 700; }
    .name.quiet { fill: var(--muted, #5a6660); font-style: italic; }
    .name.pickable { fill: #1d4ed8; text-decoration: underline; cursor: pointer; }
    .club { font-size: 11.5px; font-weight: 400; font-style: normal; fill: var(--muted, #5a6660); }
    .seed { font-size: 11.5px; font-weight: 700; fill: var(--primary, #0b6e4f); }
    .dots-tag { font-size: 10.5px; font-weight: 700; fill: #11663d; }
    .dots-tag.out { fill: #9a3412; }
    .note { font-size: 11px; fill: var(--muted, #5a6660); }
    .note.live { fill: var(--live-ink, #9a3412); font-weight: 600; }
    .pair { fill: transparent; stroke: none; cursor: pointer; }
    .pair:hover { fill: #dbeafe; fill-opacity: 0.55; }
    .pair.sel { fill: #dbeafe; stroke: #1d4ed8; stroke-width: 1.5; }
    .pair.impact { fill: #ffedd5; stroke: #9a3412; stroke-width: 1.5; }
    .tag { font-size: 10.5px; font-weight: 700; fill: var(--muted, #5a6660); pointer-events: none; }
    .tag.played { fill: var(--primary, #0b6e4f); }
    .tag.ready { fill: #1e3a8a; }
    .tag.court, .tag.changes { fill: #9a3412; }
    .caption { font-size: 10.5px; fill: var(--muted, #5a6660); pointer-events: none; }
    text { user-select: none; }
    /* Print: the whole sheet scales to fill its box (one page), with darker lines and text for paper. */
    .scroll.fit { overflow: visible; width: 100%; height: 100%; }
    .scroll.fit .sheet { width: 100%; height: 100%; }
    .scroll.fit .slot, .scroll.fit .join { stroke: #444; }
    .scroll.fit .name, .scroll.fit .name.quiet { fill: #000; }
  `,
})
export class BracketSheet {
  readonly columns = input.required<SheetColumn[]>();
  /** The flight's colour, used for the champion's line. */
  readonly color = input('#0b6e4f');
  readonly label = input('Bracket');
  /** Admin Edit draw: matches can be clicked and show status, code and score. */
  readonly interactive = input(false);
  readonly selected = input<string | null>(null);
  /** Codes of matches to mark in orange (what a correction would change). */
  readonly highlight = input<string[]>([]);
  /** Admin pick mode: player names can be clicked to choose them. */
  readonly picking = input(false);
  /** Print: no fixed size; the sheet scales to fill its container (one A4 page). Rows are a little tighter. */
  readonly fit = input(false);
  /** In fit mode a small bracket (e.g. 4 players) grows at most this much, so its text stays a normal size. */
  protected readonly maxGrow = 2;

  readonly matchClick = output<string>();
  readonly playerClick = output<{ code: string; side: 'A' | 'B' }>();

  protected onName(e: Event, t: Label): void {
    if (!t.pickable || !t.code || !t.side) return;
    e.stopPropagation();
    this.playerClick.emit({ code: t.code, side: t.side });
  }

  /** Dots right-aligned at the end of the name's line: red, yellow…, green, then "+N" or "out". */
  private dotsFor(s: SheetColumn['slots'][number], x2: number, textY: number): Partial<Label> {
    const d = s.dots;
    if (!d) return {};
    const short = isShort(d);
    const tag = short ? 'out' : d.played > d.min ? `+${d.played - d.min}` : '';
    const tagW = short ? 26 : tag ? 18 : 0;
    const start = x2 - 4 - tagW - (d.min - 1) * 12;
    const cy = textY - 4;
    const dots = dotColors(d.min).map((c, i) => ({ cx: start + i * 12, cy, color: DOT_COLORS[c], filled: i < d.played }));
    return {
      dots,
      dotsTag: tag ? { x: start + (d.min - 1) * 12 + 8, y: textY, text: tag, out: short } : undefined,
      dotsTitle: `${s.name}: ${dotsText(d)}`,
    };
  }

  protected readonly layout = computed(() => {
    const cols = this.columns();
    const interactive = this.interactive();
    const fit = this.fit() && !interactive;
    const picking = interactive && this.picking();
    const marked = new Set(this.highlight());
    const n0 = cols[0]?.slots.length ?? 0;
    const slots = cols.flatMap((c) => c.slots);
    // Column width from the longest name, so doubles pairs fit on their line.
    const inlineLen = Math.max(10, ...slots.map((s) => s.name.length + s.club.length + 1));
    // Room at the end of the line for the matches-played dots (admin), so they never run into a long name.
    const dotsW = Math.max(0, ...slots.map((s) => (s.dots ? s.dots.min * 12 + (isShort(s.dots) ? 26 : s.dots.played > s.dots.min ? 18 : 0) + 8 : 0)));
    let colW = Math.min(320 + dotsW, Math.max(interactive ? 205 : 190, Math.round(inlineLen * 7) + GAP + 14) + dotsW);
    let rowH = interactive ? 46 : fit ? 32 : 38;
    let clubBelow = false;
    if (fit) {
      // Print: try the club after the name (one line) and under it (two lines, narrower columns); keep the
      // layout that prints larger on the page, then spread the rows to use the page height.
      const inline = { colW: Math.max(170, Math.round(inlineLen * 7) + GAP + 14), rowH: 32, below: false };
      const belowLen = Math.max(10, ...slots.map((s) => Math.max(s.name.length, s.club.length * 0.85)));
      const below = { colW: Math.max(170, Math.round(belowLen * 7) + GAP + 14), rowH: 46, below: true };
      const scale = (o: { colW: number; rowH: number }) =>
        Math.min(FIT_BOX.w / (cols.length * o.colW + 20), FIT_BOX.h / (n0 * o.rowH + TOP + 10));
      const best = slots.some((s) => s.club) && scale(below) > scale(inline) ? below : inline;
      colW = best.colW;
      clubBelow = best.below;
      const w = cols.length * colW + 20;
      const fillRow = ((w * FIT_BOX.h) / FIT_BOX.w - TOP - 10) / Math.max(1, n0);
      rowH = Math.max(best.rowH, fillRow);
    }
    const ys: number[][] = [Array.from({ length: n0 }, (_, i) => TOP + (i + 0.5) * rowH)];
    for (let c = 1; c < cols.length; c++) {
      const prev = ys[c - 1];
      ys.push(prev.filter((_, i) => i % 2 === 1).map((y, k) => (prev[2 * k] + y) / 2));
    }
    const lines: Line[] = [];
    const labels: Label[] = [];
    const notes: Note[] = [];
    const paths: string[] = [];
    const pairs: Pair[] = [];
    const heads = cols.map((c, i) => ({ x: 10 + i * colW, text: c.label }));
    cols.forEach((col, c) => {
      const x = 10 + c * colW;
      const x2 = x + colW - GAP;
      const champ = c === cols.length - 1;
      ys[c].forEach((y, i) => {
        const s = col.slots[i];
        if (!s) return;
        const info = col.matches[Math.floor(i / 2)];
        lines.push({ x1: x, x2, y, champ });
        if (s.name) {
          labels.push({
            x: x + 2,
            y: clubBelow && s.club ? y - 19 : y - 6,
            name: s.name,
            club: s.club,
            seed: s.seed,
            bold: s.won || (champ && s.kind === 'player'),
            quiet: s.kind !== 'player',
            code: info?.code,
            side: i % 2 === 0 ? 'A' : 'B',
            pickable: picking && !!info && s.kind === 'player' && info.status !== 'Done' && info.code !== this.selected(),
            clubBelow,
            ...this.dotsFor(s, x2, clubBelow && s.club ? y - 19 : y - 6),
          });
        }
        // In the interactive sheet the match caption carries the score, so the note under names is left out.
        if (s.note && !interactive) notes.push({ x: x + 2, y: y + 13, text: s.note, live: false, end: false });
        if (i % 2 === 1 && !champ) {
          const yA = ys[c][i - 1];
          const ym = (yA + y) / 2;
          paths.push(`M${x2} ${yA}V${y}M${x2} ${ym}H${x2 + GAP}`);
          const live = col.live[(i - 1) / 2];
          if (interactive && info) {
            const impact = marked.has(info.code);
            const [tag, tagClass] = impact
              ? ['CHANGES', 'changes']
              : info.status === 'OnCourt'
                ? [`COURT ${info.court ?? ''}`, 'court']
                : (TAGS[info.status] ?? ['', '']);
            pairs.push({
              code: info.code,
              x: x - 4,
              y: yA - 22,
              w: colW - GAP + 8,
              h: y - yA + 40,
              tagX: x2 - 4,
              tagY: ym + 4,
              tag,
              tagClass,
              caption: info.score ? `${info.code} · ${info.score}` : info.code,
              captionY: y + 13,
              selected: info.code === this.selected(),
              impact,
            });
          } else if (live) {
            notes.push({ x: x2 - 4, y: ym + 4, text: live, live: true, end: true });
          }
        }
      });
    });
    return { w: cols.length * colW + 20, h: n0 * rowH + TOP + (interactive ? 20 : 10), lines, labels, notes, paths, heads, pairs };
  });
}
