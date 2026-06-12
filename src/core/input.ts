/** Keyboard + pointer-lock mouse input. */
export class Input {
  keys = new Set<string>();
  mouseDX = 0;
  mouseDY = 0;
  locked = false;

  constructor(private el: HTMLElement) {
    window.addEventListener('keydown', (e) => {
      if (!e.repeat) this.keys.add(e.code);
      if (['Space', 'ArrowUp', 'ArrowDown'].includes(e.code)) e.preventDefault();
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());

    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === this.el;
      document.getElementById('intro')?.classList.toggle('hidden', this.locked);
    });
    document.addEventListener('mousemove', (e) => {
      if (!this.locked) return;
      this.mouseDX += e.movementX;
      this.mouseDY += e.movementY;
    });
    document.getElementById('intro')?.addEventListener('click', () => this.lock());
  }

  lock(): void {
    this.el.requestPointerLock();
  }

  down(code: string): boolean {
    return this.keys.has(code);
  }

  /** Returns accumulated mouse deltas since last call, then resets them. */
  consumeMouse(): [number, number] {
    const d: [number, number] = [this.mouseDX, this.mouseDY];
    this.mouseDX = 0;
    this.mouseDY = 0;
    return d;
  }
}
