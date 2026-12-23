import { test, expect, type Page } from '@playwright/test';

type WebGLDiagnostic = {
  context: string | null;
  renderer: string | null;
  vendor: string | null;
  antialias: boolean | null;
  shaderCompiled: boolean;
  framebufferComplete: boolean;
  pixel: number[];
  contextLost: boolean;
};

async function diagnose(page: Page): Promise<WebGLDiagnostic> {
  return page.evaluate(() => {
    const canvas = document.querySelector('canvas') as HTMLCanvasElement | null;
    if (!canvas) throw new Error('canvas not found');
    const gl = canvas.getContext('webgl2') ?? canvas.getContext('webgl');
    if (!gl) {
      return {
        context: null,
        renderer: null,
        vendor: null,
        antialias: null,
        shaderCompiled: false,
        framebufferComplete: false,
        pixel: [],
        contextLost: true,
      };
    }
    const debug = gl.getExtension('WEBGL_debug_renderer_info');
    const shader = gl.createShader(gl.VERTEX_SHADER);
    if (!shader) throw new Error('vertex shader allocation failed');
    gl.shaderSource(shader, 'attribute vec4 position; void main() { gl_Position = position; }');
    gl.compileShader(shader);
    const framebuffer = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    gl.viewport(0, 0, 1, 1);
    gl.clearColor(0.25, 0.5, 0.75, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    const pixel = new Uint8Array(4);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
    return {
      context: gl instanceof WebGL2RenderingContext ? 'webgl2' : 'webgl',
      renderer: (debug && gl.getParameter(debug.UNMASKED_RENDERER_WEBGL)) || null,
      vendor: (debug && gl.getParameter(debug.UNMASKED_VENDOR_WEBGL)) || null,
      antialias: gl.getContextAttributes()?.antialias ?? null,
      shaderCompiled: gl.getShaderParameter(shader, gl.COMPILE_STATUS) === true,
      framebufferComplete: gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE,
      pixel: [...pixel],
      contextLost: gl.isContextLost(),
    };
  });
}

test('minimal WebGL diagnostic separates browser context failures from app failures', async ({
  page,
}) => {
  await page.setContent('<canvas id="diagnostic" width="64" height="64"></canvas>');
  const minimal = await page.evaluate(() => {
    const canvas = document.querySelector('canvas') as HTMLCanvasElement;
    const gl = canvas.getContext('webgl2') ?? canvas.getContext('webgl');
    return Boolean(gl);
  });
  expect(minimal).toBe(true);

  await page.goto('/?test=1');
  await page.getByRole('button', { name: /enter campus/i }).click();
  await expect(page.locator('canvas[aria-label="OwlWorld 3D campus"]')).toBeVisible();
  const application = await diagnose(page);
  expect(application.context).toBeTruthy();
  expect(application.shaderCompiled).toBe(true);
  expect(application.framebufferComplete).toBe(true);
  expect(application.pixel.some((value) => value > 0)).toBe(true);
  expect(application.contextLost).toBe(false);
});
