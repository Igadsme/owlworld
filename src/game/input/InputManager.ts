export class InputManager {
  private readonly keys = new Set<string>();
  private attached = false;
  private readonly preventKeys = new Set([
    'KeyW',
    'KeyA',
    'KeyS',
    'KeyD',
    'Space',
    'ShiftLeft',
    'ShiftRight',
    'ArrowUp',
    'ArrowDown',
    'ArrowLeft',
    'ArrowRight',
  ]);
  private readonly onDown = (event: KeyboardEvent) => {
    if (
      event.target instanceof HTMLElement &&
      event.target.isConnected &&
      ['INPUT', 'SELECT', 'BUTTON', 'TEXTAREA'].includes(event.target.tagName)
    )
      return;
    if (event.code === 'KeyR') this.keys.clear();
    this.keys.add(event.code);
    if (this.preventKeys.has(event.code)) event.preventDefault();
  };
  private readonly onUp = (event: KeyboardEvent) => {
    this.keys.delete(event.code);
  };
  private readonly clear = () => this.keys.clear();

  attach(): void {
    if (this.attached) return;
    window.addEventListener('keydown', this.onDown);
    window.addEventListener('keyup', this.onUp);
    window.addEventListener('blur', this.clear);
    this.attached = true;
  }
  detach(): void {
    if (!this.attached) return;
    window.removeEventListener('keydown', this.onDown);
    window.removeEventListener('keyup', this.onUp);
    window.removeEventListener('blur', this.clear);
    this.clear();
    this.attached = false;
  }
  get isAttached(): boolean {
    return this.attached;
  }
  clearKeys(): void {
    this.clear();
  }
  pressed(code: string): boolean {
    return this.keys.has(code);
  }
  movement(): { x: number; z: number } {
    return {
      x:
        Number(this.pressed('KeyD') || this.pressed('ArrowRight')) -
        Number(this.pressed('KeyA') || this.pressed('ArrowLeft')),
      z:
        Number(this.pressed('KeyS') || this.pressed('ArrowDown')) -
        Number(this.pressed('KeyW') || this.pressed('ArrowUp')),
    };
  }
}
