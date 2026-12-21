const trees = [
  [-37, -25],
  [-33, -5],
  [-39, 28],
  [-14, -31],
  [13, -32],
  [37, -24],
  [39, 1],
  [37, 34],
  [-35, 34],
  [-15, 26],
  [12, 18],
  [31, 22],
] as const;
export function Scenery() {
  return (
    <group>
      {trees.map(([x, z], index) => (
        <group key={`${x}-${z}`} position={[x, 0, z]}>
          <mesh castShadow position={[0, 2, 0]}>
            <cylinderGeometry args={[0.25, 0.4, 4, 8]} />
            <meshStandardMaterial color="#594936" />
          </mesh>
          <mesh castShadow position={[0, 4.5, 0]}>
            <icosahedronGeometry args={[2.6 + (index % 2) * 0.5, 1]} />
            <meshStandardMaterial color={index % 3 === 0 ? '#526d4e' : '#607c59'} roughness={1} />
          </mesh>
        </group>
      ))}
      {[-25, 25].map((x) => (
        <group key={x} position={[x, 0, 5]}>
          <mesh position={[0, 0.7, 0]}>
            <boxGeometry args={[2.5, 0.15, 0.55]} />
            <meshStandardMaterial color="#6f4f37" />
          </mesh>
          <mesh position={[0, 1.25, -0.22]}>
            <boxGeometry args={[2.5, 0.9, 0.12]} />
            <meshStandardMaterial color="#806044" />
          </mesh>
        </group>
      ))}
      {[-20, 20].map((x) => (
        <group key={`light-${x}`} position={[x, 0, 3]}>
          <mesh position={[0, 2, 0]}>
            <cylinderGeometry args={[0.08, 0.08, 4, 8]} />
            <meshStandardMaterial color="#292c2d" />
          </mesh>
          <mesh position={[0, 4, 0]}>
            <sphereGeometry args={[0.22, 12, 8]} />
            <meshStandardMaterial color="#f4d995" emissive="#bf8734" emissiveIntensity={2} />
          </mesh>
        </group>
      ))}
    </group>
  );
}
