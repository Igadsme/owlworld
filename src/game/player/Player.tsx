import { useRef, useState } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { CapsuleCollider, RigidBody, type RapierRigidBody } from '@react-three/rapier';
import * as THREE from 'three';
import { WORLD } from '../config';
import { cameraRelativeMovement, respawnPosition, withinWorld } from '../math/movement';
import { InputManager } from '../input/InputManager';
import type { MovementState } from '../../types/game';

export function Player({
  onState,
}: {
  onState: (state: {
    movementState: MovementState;
    grounded: boolean;
    coordinates: [number, number, number];
  }) => void;
}) {
  const body = useRef<RapierRigidBody>(null);
  const input = useRef(new InputManager());
  const [movementState, setMovementState] = useState<MovementState>('idle');
  const { camera } = useThree();
  const yaw = useRef(0);
  const velocityY = useRef(0);
  const grounded = useRef(true);
  const avatar = useRef<THREE.Group>(null);

  useFrame((_, delta) => {
    if (!body.current) return;
    const manager = input.current;
    if (!manager.isAttached) manager.attach();
    if (manager.pressed('KeyR')) {
      body.current.setTranslation(
        { x: WORLD.spawn[0], y: WORLD.spawn[1], z: WORLD.spawn[2] },
        true,
      );
      velocityY.current = 0;
    }
    const raw = manager.movement();
    const move = cameraRelativeMovement(raw, yaw.current);
    const sprinting = manager.pressed('ShiftLeft') || manager.pressed('ShiftRight');
    const speed = sprinting ? WORLD.sprintSpeed : WORLD.walkSpeed;
    const translation = body.current.translation();
    grounded.current = translation.y <= WORLD.spawn[1] + 0.08;
    if (grounded.current) velocityY.current = Math.max(0, velocityY.current);
    if (manager.pressed('Space') && grounded.current) {
      velocityY.current = WORLD.jumpVelocity;
      grounded.current = false;
    }
    velocityY.current += WORLD.gravity * Math.min(delta, 0.05);
    const nextY = translation.y + velocityY.current * delta;
    const next = {
      x: translation.x + move.x * speed * delta,
      y: Math.max(WORLD.spawn[1], nextY),
      z: translation.z + move.z * speed * delta,
    };
    if (Math.abs(next.x) < WORLD.width / 2 - 1 && Math.abs(next.z) < WORLD.depth / 2 - 1)
      body.current.setTranslation(next, true);
    const moving = Math.hypot(move.x, move.z) > 0.01;
    const nextState: MovementState = !grounded.current
      ? velocityY.current > 0
        ? 'jumping'
        : 'falling'
      : moving
        ? sprinting
          ? 'running'
          : 'walking'
        : 'idle';
    if (nextState !== movementState) setMovementState(nextState);
    if (avatar.current) {
      avatar.current.rotation.y = moving ? Math.atan2(move.x, move.z) : avatar.current.rotation.y;
      avatar.current.position.y = Math.sin(performance.now() * 0.012) * (moving ? 0.04 : 0.01);
    }
    const target = new THREE.Vector3(next.x, next.y + WORLD.cameraHeight, next.z);
    const offset = new THREE.Vector3(Math.sin(yaw.current) * 7, 4.3, Math.cos(yaw.current) * 7);
    camera.position.lerp(target.clone().add(offset), 1 - Math.pow(0.001, delta));
    camera.lookAt(target);
    const coordinates: [number, number, number] = [next.x, next.y, next.z];
    onState({ movementState: nextState, grounded: grounded.current, coordinates });
    if (!withinWorld(coordinates, WORLD.width, WORLD.depth)) {
      const safe = respawnPosition(WORLD.spawn, coordinates);
      body.current.setTranslation({ x: safe[0], y: safe[1], z: safe[2] }, true);
    }
  });

  return (
    <RigidBody
      ref={body}
      colliders={false}
      position={WORLD.spawn}
      enabledRotations={[false, false, false]}
      restitution={0}
      friction={1}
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
