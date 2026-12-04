import { Directive, ElementRef, OnDestroy, afterNextRender, inject } from '@angular/core';

/**
 * Shrinks the text inside an element until it fits the element's box (never grows it past its CSS size).
 * Used on the court screen so a long doubles pairing gets smaller instead of being cut off. Re-checks when
 * the box is resized or the text changes.
 */
@Directive({ selector: '[appFitText]' })
export class FitText implements OnDestroy {
  private readonly el = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private resize?: ResizeObserver;
  private mutate?: MutationObserver;
  private frame = 0;

  constructor() {
    afterNextRender(() => {
      if (typeof ResizeObserver !== 'undefined') {
        this.resize = new ResizeObserver(() => this.schedule());
        this.resize.observe(this.el);
        // The CSS size can follow the parent box (container units), which may resize while this box does not.
        if (this.el.parentElement) this.resize.observe(this.el.parentElement);
      }
      if (typeof MutationObserver !== 'undefined') {
        this.mutate = new MutationObserver(() => this.schedule());
        this.mutate.observe(this.el, { childList: true, subtree: true, characterData: true });
      }
      this.fit();
    });
  }

  private schedule(): void {
    if (typeof requestAnimationFrame === 'undefined') return this.fit();
    cancelAnimationFrame(this.frame);
    this.frame = requestAnimationFrame(() => this.fit());
  }

  /** Spills out of the box? Large display fonts reach a little past their line height, so allow that. */
  private overflows(): boolean {
    const e = this.el;
    const slack = Math.max(2, parseFloat(getComputedStyle(e).fontSize) * 0.2);
    return e.scrollHeight > e.clientHeight + slack || e.scrollWidth > e.clientWidth + 1;
  }

  /** Back to the CSS size, then step down (to half at most) while the text spills out of the box. */
  private fit(): void {
    const e = this.el;
    e.style.fontSize = '';
    if (!e.clientHeight || !this.overflows()) return;
    const base = parseFloat(getComputedStyle(e).fontSize);
    for (let scale = 0.94; scale >= 0.5 && this.overflows(); scale -= 0.06) {
      e.style.fontSize = `${base * scale}px`;
    }
  }

  ngOnDestroy(): void {
    this.resize?.disconnect();
    this.mutate?.disconnect();
    if (typeof cancelAnimationFrame !== 'undefined') cancelAnimationFrame(this.frame);
  }
}
