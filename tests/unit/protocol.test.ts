import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_APPEARANCE,
  appearanceSchema,
  randomAppearance,
  requiredItems,
} from '../../shared/core/appearance';
import { IDLE_INPUT } from '../../shared/core/controller';
import {
  decodeInputs,
  decodeSnapshot,
  encodeInputs,
  encodeSnapshot,
  quantizeYaw,
  type Snapshot,
} from '../../shared/protocol/binary';
import { formatInvite, normalizeInvite } from '../../shared/protocol/beta';
import { parseClientMessage } from '../../shared/protocol/messages';
import { VERSION } from '../../shared/version';
import { CAMPUS_IDS, getCampus } from '../../shared/world/campus';

const uuid = '7b0c2b0e-52a7-4d3e-9a39-0a3a5a8f3f10';

describe('binary frames', () => {
  it('round-trips inputs', () => {
    const inputs = [
      { x: 1, z: -1, sprint: true, jump: false, yaw: quantizeYaw(-2.2) },
      { x: 0, z: 1, sprint: false, jump: true, yaw: quantizeYaw(9) },
    ];
    expect(decodeInputs(encodeInputs(70_000, inputs))).toEqual({ firstSeq: 70_000, inputs });
  });
  it('rejects malformed input frames', () => {
    const good = new Uint8Array(encodeInputs(1, [IDLE_INPUT]));
    expect(decodeInputs(good.slice(0, 8))).toBeNull();
    expect(decodeInputs(new Uint8Array([...good, 0]))).toBeNull();
    expect(decodeInputs(Uint8Array.from(good, (v, i) => (i === 0 ? 9 : v)))).toBeNull();
    expect(decodeInputs(Uint8Array.from(good, (v, i) => (i === 1 ? 0 : v)))).toBeNull();
    expect(decodeInputs(Uint8Array.from(good, (v, i) => (i === 6 ? 0b11 : v)))).toBeNull();
    expect(decodeInputs(Uint8Array.from(good, (v, i) => (i === 6 ? 0xff : v)))).toBeNull();
    expect(decodeInputs(new Uint8Array(4000))).toBeNull();
  });
  it('round-trips snapshots, others within 3 cm, out to the far corners of both campuses', () => {
    const snapshot: Snapshot = {
      serverTime: 1_900_000_000_123,
      ack: 42,
      self: {
        position: [1.5, 0, -2.25],
        velocity: [0.5, -1, 0],
        facing: 0.5,
        grounded: true,
        jumpWasDown: true,
        movement: 'running',
        animation: 'dance',
        epoch: 7,
        ride: null,
      },
      vehicles: [],
      entities: [{ id: 65535, x: -157.96875, y: 4.2, z: 127.5, facing: 0, animation: 'sitting' }],
    };
    expect(decodeSnapshot(encodeSnapshot(snapshot))).toEqual(snapshot);
    const riding: Snapshot = {
      ...snapshot,
      self: { ...snapshot.self, animation: 'driving', ride: { vehicle: 3, seat: 1, cap: 4 } },
      vehicles: [{ index: 3, state: 34, x: -12.5, y: 2, z: 80.25, yaw: 0, speed: 8.5 }],
    };
    const seen = decodeSnapshot(encodeSnapshot(riding))!;
    expect(seen.self.ride).toEqual({ vehicle: 3, seat: 1, cap: 4 });
    expect(seen.vehicles).toHaveLength(1);
    expect(seen.vehicles[0]).toMatchObject({ index: 3, state: 34 });
    expect(seen.vehicles[0].x).toBeCloseTo(-12.5, 1);
    expect(seen.vehicles[0].speed).toBeCloseTo(8.5, 1);
    expect(
      decodeSnapshot(
        encodeSnapshot({
          ...riding,
          self: { ...riding.self, ride: { vehicle: 3, seat: 0, cap: Infinity } },
        }),
      )!.self.ride!.cap,
    ).toBe(Infinity);
    for (const id of CAMPUS_IDS) {
      const { minX, maxX, minZ, maxZ } = getCampus(id).bounds;
      for (const [x, z] of [
        [minX + 0.123, minZ + 0.123],
        [maxX - 0.123, maxZ - 0.123],
      ]) {
        const far = { ...snapshot, entities: [{ ...snapshot.entities[0], x, z }] };
        const [seen] = decodeSnapshot(encodeSnapshot(far))!.entities;
        expect(Math.abs(seen.x - x)).toBeLessThan(0.02);
        expect(Math.abs(seen.z - z)).toBeLessThan(0.02);
      }
    }
    expect(decodeSnapshot(encodeSnapshot(snapshot).slice(0, 50))).toBeNull();
    expect(decodeSnapshot(new ArrayBuffer(3))).toBeNull();
  });
});

describe('client messages', () => {
  it('accepts well-formed messages', () => {
    for (const message of [
      { t: 'interact', id: 'fountain' },
      { t: 'chat', channel: 'dm', to: uuid, text: 'hi' },
      { t: 'appearance', appearance: DEFAULT_APPEARANCE },
      { t: 'rtc', to: uuid, signal: { type: 'offer', sdp: 'v=0' } },
      { t: 'minigame', input: { kind: 'sequence', pads: [0, 3] } },
    ])
      expect(parseClientMessage(JSON.stringify(message)), message.t).toEqual(message);
  });
  it('rejects everything else', () => {
    for (const raw of [
      'nonsense',
      'null',
      '[]',
      '{"t":"teleport","x":0}',
      '{"t":"interact"}',
      '{"t":"interact","id":"a","admin":true}',
      '{"t":"emote","emote":"fly"}',
      '{"t":"chat","channel":"local","text":""}',
      `{"t":"chat","channel":"local","text":"${'a'.repeat(600)}"}`,
      '{"t":"chat","channel":"dm","to":"everyone","text":"hi"}',
      '{"t":"choose","index":-1}',
      '{"t":"choose","index":1.5}',
      `{"t":"appearance","appearance":${JSON.stringify({ ...DEFAULT_APPEARANCE, height: 40 })}}`,
      `{"t":"rtc","to":"${uuid}","signal":{"type":"offer","sdp":"${'x'.repeat(13_000)}"}}`,
      `"${'x'.repeat(20_000)}"`,
    ])
      expect(parseClientMessage(raw), raw.slice(0, 60)).toBeNull();
  });
});

describe('appearance', () => {
  it('generates only valid looks that need nothing unlocked', () => {
    for (let seed = 0; seed < 300; seed += 1) {
      const look = randomAppearance(seed);
      expect(appearanceSchema.safeParse(look).success).toBe(true);
      expect(requiredItems(look)).toEqual([]);
    }
    expect(requiredItems({ ...DEFAULT_APPEARANCE, head: 'grad-cap', back: 'owl-wings' })).toEqual([
      'grad-cap',
      'owl-wings',
    ]);
  });
});

describe('version and invitations', () => {
  it('shows the version that the packages carry', () => {
    for (const file of ['package.json', 'server/package.json'])
      expect((JSON.parse(readFileSync(file, 'utf8')) as { version: string }).version).toBe(VERSION);
  });
  it('reads a code however it is typed, and nothing else', () => {
    expect(normalizeInvite(' abcd-efgh jkmn')).toBe('ABCDEFGHJKMN');
    expect(formatInvite('ABCDEFGHJKMN')).toBe('ABCD-EFGH-JKMN');
    for (const bad of ['', 'ABCD', 'ABCD-EFGH-JKMO', 'ABCD-EFGH-JKMN-2'])
      expect(normalizeInvite(bad)).toBeNull();
  });
});
