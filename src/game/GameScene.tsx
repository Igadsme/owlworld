import { useState } from 'react';
import { Canvas } from '@react-three/fiber';
import { Sky } from '@react-three/drei';
import { Physics, RigidBody, CuboidCollider } from '@react-three/rapier';
import { Player } from './player/Player';
import { World } from './world/World';
import { BUILDINGS, WORLD } from './config';
import { useGameStore } from '../stores/gameStore';
import type { MovementState } from '../types/game';
import { Hud } from '../components/ui/Hud';

function PhysicsWorld({
  onState,
}: {
  onState: (state: {
    movementState: MovementState;
    grounded: boolean;
    coordinates: [number, number, number];
    cameraYaw: number;
    jumpPressed: boolean;
    inputAttached: boolean;
    frame: number;
    velocityY: number;
  }) => void;
}) {
  const quality = useGameStore((state) => state.settings.graphicsQuality);
  const shadows = useGameStore((state) => state.settings.shadows);
  const phase = useGameStore((state) => state.phase);
  const dpr =
    quality === 'low'
      ? ([1, 1] as [number, number])
      : quality === 'medium'
        ? ([1, 1.5] as [number, number])
        : ([1, 2] as [number, number]);
  return (
    <Canvas
      fallback={
        <div className="render-fallback" role="alert">
          <strong>3D rendering unavailable</strong>
          <span>Enable WebGL or use a supported desktop browser, then reload OwlWorld.</span>
        </div>
      }
      shadows={shadows}
      dpr={dpr}
      camera={{ fov: 55, near: 0.1, far: 180, position: [0, 5, 25] }}
      gl={{ antialias: quality !== 'low', powerPreference: 'high-performance' }}
      onCreated={({ gl }) => {
        gl.setClearColor('#8caaad');
        gl.domElement.tabIndex = 0;
        gl.domElement.setAttribute('aria-label', 'OwlWorld 3D campus');
      }}
    >
      <Sky
        distance={450000}
        sunPosition={[80, 60, -40]}
        turbidity={8}
        rayleigh={2}
        mieCoefficient={0.004}
        mieDirectionalG={0.8}
      />
      <ambientLight intensity={0.8} />
      <directionalLight
        castShadow={shadows}
        position={[40, 60, 20]}
        intensity={2.2}
        shadow-mapSize-width={quality === 'high' ? 2048 : 1024}
        shadow-mapSize-height={quality === 'high' ? 2048 : 1024}
        shadow-camera-far={140}
      />
      <Physics gravity={[0, WORLD.gravity, 0]} paused={phase !== 'PLAYING'} timeStep="vary">
        <World />
        <RigidBody type="fixed" colliders={false}>
          <CuboidCollider args={[WORLD.width / 2, 0.1, WORLD.depth / 2]} position={[0, -0.1, 0]} />
          {/** building proxy walls keep the demo safe */}
          <CuboidCollider args={[WORLD.width / 2, 4, 0.5]} position={[0, 4, -WORLD.depth / 2]} />
          <CuboidCollider args={[WORLD.width / 2, 4, 0.5]} position={[0, 4, WORLD.depth / 2]} />
          <CuboidCollider args={[0.5, 4, WORLD.depth / 2]} position={[-WORLD.width / 2, 4, 0]} />
          <CuboidCollider args={[0.5, 4, WORLD.depth / 2]} position={[WORLD.width / 2, 4, 0]} />
        </RigidBody>
        {BUILDINGS.map((building) => (
          <RigidBody
            key={`collider-${building.name}`}
            type="fixed"
            colliders={false}
            position={building.position}
          >
            <CuboidCollider
              args={[building.size[0] / 2, building.size[1] / 2, building.size[2] / 2]}
            />
          </RigidBody>
        ))}
        <Player onState={onState} />
      </Physics>
    </Canvas>
  );
}

export function GameScene() {
  const [player, setPlayer] = useState({
    movementState: 'idle' as MovementState,
    grounded: true,
    coordinates: WORLD.spawn,
    cameraYaw: 0,
    jumpPressed: false,
    inputAttached: false,
    frame: 0,
    velocityY: 0,
  });
  const setPhase = useGameStore((state) => state.setPhase);
  const sessionId = useGameStore((state) => state.sessionId);
  return (
    <div className="game-view">
      <PhysicsWorld key={sessionId} onState={setPlayer} />
      <Hud {...player} />
      <button className="pause-button" onClick={() => setPhase('PAUSED')} aria-label="Pause game">
        Ⅱ
      </button>
    </div>
  );
}
