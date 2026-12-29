import * as THREE from 'three';

export interface LabelInput {
  key: string;
  x: number;
  y: number;
  z: number;
  name: string;
  tone: 'self' | 'player' | 'friend' | 'npc' | 'staff' | 'pin';
  badge?: string;
  bubble?: string;
  speaking?: boolean;
  /** 0..1 */
  opacity: number;
}

interface Label {
  root: HTMLDivElement;
  name: HTMLSpanElement;
  badge: HTMLSpanElement;
  bubble: HTMLDivElement;
  seen: number;
  state: string;
}

/**
 * Nameplates and speech bubbles as page elements over the canvas: sharp at any resolution and
 * readable by assistive technology, which text baked into the scene is not.
 */
export class Labels {
  private readonly pool = new Map<string, Label>();
  private readonly vector = new THREE.Vector3();
  private frame = 0;

  constructor(private readonly layer: HTMLElement) {}

  private create(): Label {
    const root = document.createElement('div');
    const bubble = document.createElement('div');
    const plate = document.createElement('div');
    const badge = document.createElement('span');
    const name = document.createElement('span');
    bubble.className = 'label-bubble';
    plate.className = 'label-plate';
    badge.className = 'label-badge';
    plate.append(badge, name);
    root.append(bubble, plate);
    this.layer.append(root);
    return { root, name, badge, bubble, seen: 0, state: '' };
  }

  update(items: LabelInput[], camera: THREE.Camera, width: number, height: number): void {
    this.frame += 1;
    for (const item of items) {
      this.vector.set(item.x, item.y, item.z).project(camera);
      if (this.vector.z > 1 || Math.abs(this.vector.x) > 1.15 || Math.abs(this.vector.y) > 1.2)
        continue;
      let label = this.pool.get(item.key);
      if (!label) {
        label = this.create();
        this.pool.set(item.key, label);
      }
      label.seen = this.frame;
      const state = `${item.tone}|${item.name}|${item.badge ?? ''}|${item.bubble ?? ''}|${item.speaking ? 1 : 0}`;
      if (state !== label.state) {
        label.state = state;
        label.root.className = `label label-${item.tone}${item.speaking ? ' is-speaking' : ''}`;
        label.name.textContent = item.name;
        label.badge.textContent = item.badge ?? '';
        label.badge.hidden = !item.badge;
        label.bubble.textContent = item.bubble ?? '';
        label.bubble.hidden = !item.bubble;
        (label.name.parentElement as HTMLElement).hidden = !item.name;
      }
      const px = ((this.vector.x + 1) / 2) * width;
      const py = ((1 - this.vector.y) / 2) * height;
      label.root.style.transform = `translate3d(${px.toFixed(1)}px, ${py.toFixed(1)}px, 0) translate(-50%, -100%)`;
      label.root.style.opacity = item.opacity.toFixed(2);
      label.root.style.zIndex = String(Math.round((1 - this.vector.z) * 100000));
    }
    for (const [key, label] of this.pool) {
      if (label.seen === this.frame) continue;
      label.root.remove();
      this.pool.delete(key);
    }
  }

  clear(): void {
    for (const label of this.pool.values()) label.root.remove();
    this.pool.clear();
  }
}
