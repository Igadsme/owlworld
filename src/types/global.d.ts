export {};

declare global {
  interface Window {
    __owlworldTeleport?: (x: number, y: number, z: number) => void;
    __owlworldTeleportTarget?: [number, number, number] | null;
  }
}
