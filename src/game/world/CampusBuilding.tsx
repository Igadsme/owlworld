import { BUILDINGS } from '../config';

type Building = (typeof BUILDINGS)[number];
export function CampusBuilding({ position, size, color }: Building) {
  const [width, height, depth] = size;
  return (
    <group position={position}>
      <mesh castShadow receiveShadow>
        <boxGeometry args={size} />
        <meshStandardMaterial color={color} roughness={0.8} />
      </mesh>
      <mesh position={[0, height / 2 + 0.25, 0]} castShadow rotation={[0, Math.PI / 4, 0]}>
        <coneGeometry args={[Math.max(width, depth) * 0.39, 0.5, 4]} />
        <meshStandardMaterial color="#34393a" />
      </mesh>
      <mesh position={[0, 0.5, depth / 2 + 0.01]}>
        <boxGeometry args={[Math.min(width * 0.65, 7), 1.7, 0.04]} />
        <meshStandardMaterial color="#304a52" metalness={0.2} roughness={0.25} />
      </mesh>
      <mesh position={[0, -height / 2 - 0.08, 0]}>
        <boxGeometry args={[width + 0.3, 0.16, depth + 0.3]} />
        <meshStandardMaterial color="#67665c" />
      </mesh>
      <mesh position={[0, height / 2 + 0.55, depth / 2 + 0.06]}>
        <planeGeometry args={[Math.min(width * 0.6, 6), 0.45]} />
        <meshBasicMaterial color="#f0ddb0" />
      </mesh>
    </group>
  );
}
