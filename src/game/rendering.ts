/** The renderer needs WebGL 2; every current desktop browser has it unless it is switched off. */
export function isWebGLSupported(): boolean {
  if (typeof document === 'undefined') return false;
  try {
    return Boolean(document.createElement('canvas').getContext('webgl2'));
  } catch {
    return false;
  }
}
