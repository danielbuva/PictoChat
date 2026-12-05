/** A privacy-restricted context can expose only a generic renderer name. */
export function rendererName(gl: WebGLRenderingContext | WebGL2RenderingContext): string {
  try {
    const debug = gl.getExtension("WEBGL_debug_renderer_info");
    return gl.getParameter(debug?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER) ?? "";
  } catch { return ""; }
}

export function isSoftwareRenderer(name: string): boolean {
  return /\b(?:swiftshader|llvmpipe|softpipe|lavapipe)\b|microsoft basic render driver|microsoft[^,)]*\bwarp\b/i.test(name);
}
