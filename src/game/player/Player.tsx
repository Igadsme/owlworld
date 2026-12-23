import { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { CapsuleCollider, RigidBody, type RapierRigidBody } from '@react-three/rapier';
import * as THREE from 'three';
import { BUILDING_COLLIDERS, WORLD } from '../config';
import { InputManager } from '../input/InputManager';
import { createControllerState, stepPlayer, type ControllerState } from '../math/playerController';
import { clampPitch } from '../math/movement';
import { useGameStore } from '../../stores/gameStore';
import type { MovementState } from '../../types/game';

type PlayerFrameState = {
  movementState: MovementState;
  grounded: boolean;
  coordinates: [number, number, number];
  cameraYaw: number;
  jumpPressed: boolean;
  inputAttached: boolean;
  frame: number;
  velocityY: number;
};

export function Player({ onState }: { onState: (state: PlayerFrameState) => void }) {
  const body = useRef<RapierRigidBody>(null);
  const input = useRef(new InputManager());
  const controller = useRef<ControllerState>(createControllerState(WORLD.spawn));
  const avatar = useRef<THREE.Group>(null);
  const { camera } = useThree();
  const phase = useGameStore((state) => state.phase);
  const settings = useGameStore((state) => state.settings);
  const pointerActive = useRef(false);
  const frame = useRef(0);

  useEffect(() => {
    input.current.attach();
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof HTMLCanvasElement) pointerActive.current = true;
    };
    const onPointerMove = (event: PointerEvent) => {
      if (!pointerActive.current) return;
      controller.current.yaw -= event.movementX * 0.003 * settings.mouseSensitivity;
      controller.current.pitch = clampPitch(
        controller.current.pitch - event.movementY * 0.0025 * settings.mouseSensitivity,
      );
    };
    const onPointerUp = () => {
      pointerActive.current = false;
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.code === 'Escape') {
        pointerActive.current = false;
        input.current.clearKeys();
      }
      if (event.code === 'KeyR') {
        controller.current = {
          ...createControllerState(WORLD.spawn),
          yaw: controller.current.yaw,
          pitch: controller.current.pitch,
        };
        input.current.clearKeys();
      }
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      input.current.detach();
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [settings.mouseSensitivity]);

  useFrame((_, delta) => {
    frame.current += 1;
    if (phase !== 'PLAYING') {
      input.current.clearKeys();
      return;
    }
    const manager = input.current;
    if (window.__owlworldTeleportTarget) {
      const [x, y, z] = window.__owlworldTeleportTarget;
      controller.current = {
        ...createControllerState([x, y, z]),
        yaw: controller.current.yaw,
        pitch: controller.current.pitch,
      };
      window.__owlworldTeleportTarget = null;
    }
    controller.current = stepPlayer(
      controller.current,
      {
        ...manager.movement(),
        sprint: manager.pressed('ShiftLeft') || manager.pressed('ShiftRight'),
        jump: manager.pressed('Space'),
        reset: manager.pressed('KeyR'),
      },
      delta,
      WORLD,
      BUILDING_COLLIDERS,
    );
    const state = controller.current;
    body.current?.setNextKinematicTranslation({
      x: state.position[0],
      y: state.position[1],
      z: state.position[2],
    });
    if (avatar.current) {
      const moving = state.movementState === 'walking' || state.movementState === 'running';
      avatar.current.rotation.y = state.yaw;
      avatar.current.position.y =
        Math.sin(performance.now() * (state.movementState === 'running' ? 0.02 : 0.012)) *
        (moving ? 0.04 : 0.01);
      avatar.current.scale.y =
        state.movementState === 'jumping' || state.movementState === 'falling' ? 1.03 : 1;
    }
    const distance = settings.cameraDistance;
    const target = new THREE.Vector3(
      state.position[0],
      state.position[1] + WORLD.cameraHeight,
      state.position[2],
    );
    const horizontal = Math.cos(state.pitch) * distance;
    const offset = new THREE.Vector3(
      Math.sin(state.yaw) * horizontal,
      Math.sin(state.pitch) * distance + 1.1,
      Math.cos(state.yaw) * horizontal,
    );
    camera.position.lerp(target.clone().add(offset), 1 - Math.pow(0.001, Math.min(delta, 0.05)));
    camera.lookAt(target);
    onState({
      movementState: state.movementState,
      grounded: state.grounded,
      coordinates: state.position,
      cameraYaw: state.yaw,
      jumpPressed: manager.pressed('Space'),
      inputAttached: manager.isAttached,
      frame: frame.current,
      velocityY: state.velocityY,
    });
  });

  return (
    <RigidBody
      ref={body}
      type="kinematicPosition"
      colliders={false}
      position={WORLD.spawn}
      enabledRotations={[false, false, false]}
    >
      <CapsuleCollider args={[0.5, WORLD.playerRadius]} />
      <group ref={avatar} position={[0, 1, 0]} castShadow>
        <mesh position={[0, 0.85, 0]} castShadow>
          <sphereGeometry args={[0.34, 16, 12]} />
          <meshStandardMaterial color="#be805e" />
        </mesh>
        <mesh position={[0, 0.38, 0]} castShadow>
          <capsuleGeometry args={[0.43, 0.8, 6, 12]} />
          <meshStandardMaterial color="#344956" />
        </mesh>
        <mesh position={[0, 1.16, 0]} castShadow>
          <coneGeometry args={[0.4, 0.22, 4]} />
          <meshStandardMaterial color="#d6a04a" />
        </mesh>
        <mesh position={[-0.2, 0.2, 0]} castShadow rotation-z={0.04}>
          <capsuleGeometry args={[0.12, 0.65, 4, 8]} />
          <meshStandardMaterial color="#283339" />
        </mesh>
        <mesh position={[0.2, 0.2, 0]} castShadow rotation-z={-0.04}>
          <capsuleGeometry args={[0.12, 0.65, 4, 8]} />
          <meshStandardMaterial color="#283339" />
        </mesh>
        <mesh position={[-0.49, 0.38, 0]} castShadow rotation-z={Math.PI / 2}>
          <capsuleGeometry args={[0.1, 0.5, 4, 8]} />
          <meshStandardMaterial color="#be805e" />
        </mesh>
        <mesh position={[0.49, 0.38, 0]} castShadow rotation-z={Math.PI / 2}>
          <capsuleGeometry args={[0.1, 0.5, 4, 8]} />
          <meshStandardMaterial color="#be805e" />
        </mesh>
      </group>
    </RigidBody>
  );
}
