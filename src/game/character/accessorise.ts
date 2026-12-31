import * as THREE from 'three';
import type { Appearance } from '../../../shared/core/appearance';
import type { Figure } from './accessories';
import { standing, type Dress, type Frame } from './avatars';
import type { PeopleKit } from './material';
import { BONE, BONES } from './rig';
import { buildWear } from './wear';

const ZONE = { hair: 2, top: 3, bottom: 4 } as const;

/** Whatever the game models itself and somebody wears on top of their photographed clothes. */
export function accessorise(
  kit: PeopleKit,
  look: Appearance,
  frame: Frame,
  head: Dress,
  body: Dress,
): Dress[] {
  if ([look.head, look.eyewear, look.back, look.wrist].every((worn) => worn === 'none')) return [];
  const { joints } = frame;
  const points = (dress: Dress, keep: (i: number, zone: number) => boolean): THREE.Vector3[] => {
    const at = standing(dress, joints);
    const zone = dress.lods[0].attributes._zone;
    const out: THREE.Vector3[] = [];
    for (let i = 0; i < zone.count; i += 1)
      if (keep(i, zone.getX(i))) out.push(new THREE.Vector3().fromArray(at, i * 3));
    return out;
  };
  const { skinIndex, skinWeight } = body.lods[0].attributes;
  const arm = (i: number): boolean => {
    let share = 0;
    for (let k = 0; k < 4; k += 1)
      if (/^(arm|fore|hand|thumb|knuckle|finger)/.test(BONES[skinIndex.getComponent(i, k)]))
        share += skinWeight.getComponent(i, k);
    return share > 0.43;
  };
  const figure: Figure = {
    look,
    joints,
    scale: look.height,
    eyeY: joints[BONE.eyeL * 3 + 1],
    eyeZ: joints[BONE.eyeL * 3 + 2] + 0.012 * look.height,
    head: points(head, (_, zone) => zone !== ZONE.hair && zone !== 0),
    chest: points(body, (i, zone) => zone === ZONE.top && !arm(i)),
    hips: points(body, (_, zone) => zone === ZONE.bottom),
    skin: standing(body, joints),
    hair: points(head, (_, zone) => zone === ZONE.hair),
  };
  const lods = buildWear(figure);
  if (!lods) return [];
  const inverses = BONES.map((_, bone) =>
    new THREE.Matrix4().makeTranslation(
      -joints[bone * 3],
      -joints[bone * 3 + 1],
      -joints[bone * 3 + 2],
    ),
  );
  return [{ lods, material: kit.wear, inverses }];
}
