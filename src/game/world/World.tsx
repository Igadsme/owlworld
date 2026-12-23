import { BUILDINGS, WORLD } from '../config';
import { CampusBuilding } from './CampusBuilding';
import { Scenery } from './Scenery';

export function World() {
  return (
    <group>
      <mesh receiveShadow rotation-x={-Math.PI / 2} position={[0, -0.08, 0]}>
        <planeGeometry args={[WORLD.width, WORLD.depth]} />
        <meshStandardMaterial color="#718767" roughness={1} />
      </mesh>
      <mesh receiveShadow position={[0, 0.02, 5]}>
        <boxGeometry args={[16, 0.1, 54]} />
        <meshStandardMaterial color="#c2b49b" />
      </mesh>
      <mesh receiveShadow position={[0, 0.04, -12]} rotation-y={Math.PI / 2}>
        <boxGeometry args={[12, 0.1, 72]} />
        <meshStandardMaterial color="#c2b49b" />
      </mesh>
      <mesh position={[0, 0.06, 5]}>
        <boxGeometry args={[5, 0.12, 54]} />
        <meshStandardMaterial color="#9b8f7c" />
      </mesh>
      {BUILDINGS.map((building) => (
        <CampusBuilding key={building.name} {...building} />
      ))}
      <Scenery />
      <mesh position={[0, 0.1, 5]}>
        <ringGeometry args={[7, 7.3, 48]} />
        <meshBasicMaterial color="#d6a04a" />
      </mesh>
      <mesh position={[0, 0.12, 5]}>
        <circleGeometry args={[7, 48]} />
        <meshStandardMaterial color="#bcae91" />
      </mesh>
      <mesh position={[0, 0.2, 5]}>
        <circleGeometry args={[3.5, 48]} />
        <meshStandardMaterial color="#7a926e" />
      </mesh>
      <group position={[0, 2.2, 1]}>
        <mesh>
          <boxGeometry args={[0.12, 3.5, 0.12]} />
          <meshStandardMaterial color="#24272a" />
        </mesh>
        <mesh position={[0, 1.3, 0]}>
          <boxGeometry args={[2.7, 0.8, 0.12]} />
          <meshStandardMaterial color="#d6a04a" />
        </mesh>
        <mesh position={[0, 1.3, 0.08]}>
          <boxGeometry args={[2.4, 0.5, 0.03]} />
          <meshStandardMaterial color="#292a27" />
        </mesh>
      </group>
    </group>
  );
}
