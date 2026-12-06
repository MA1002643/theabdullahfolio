import { readFileSync } from 'node:fs';
import path from 'node:path';
import { act, render, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

// The hero cinemagraph's gates and its fail-safety (issue #31, owner
// 2026-11-19; CLAUDE.md §5). The effect is ambient decoration over the hero
// still, so every gate errs toward the still: reduced motion never mounts
// (or downloads) the chunk, a browser that cannot create WebGL is never
// asked to, and when the mounted chunk cannot actually start a context
// (jsdom's honest state) it renders NOTHING rather than a dead canvas —
// the still beneath is the page.

let reduced = false;
let webgl = true;
vi.mock('@/hooks/useReducedMotion', () => ({ useReducedMotion: () => reduced }));
vi.mock('@/components/motion/useStaticMotion', () => ({ useStaticMotion: () => false }));
vi.mock('@/lib/webglSupport', () => ({ canCreateWebGL: () => webgl }));
// Idle time is now: the gate itself is what these tests exercise.
vi.mock('@/lib/whenIdle', () => ({
  whenIdle: (cb) => {
    cb();
    return () => {};
  },
}));

const { default: HeroMedia } = await import('@/components/case-study/HeroMedia');
const { default: HeroSceneEffect } = await import('@/components/case-study/HeroSceneEffect');

const EFFECT = {
  water: [[0, 0.5, 0.3, 0.7]],
  mist: [[0, 0.4, 0.3, 0.6]],
  lights: [[0.14, 0.65, 0.07]],
};
const MEDIA = {
  src: '/projects/theabdullahfolio/hero.webp',
  alt: 'The home page still',
  width: 1600,
  height: 1000,
  effect: EFFECT,
};

// jsdom's getContext logs "not implemented" unless stubbed; returning null is
// exactly the browser-without-WebGL answer the component must survive.
const stubContext = () =>
  vi.spyOn(window.HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);

// A WebGL context that succeeds at every setup step, so the component takes
// its REAL path: compile, link, uniforms, texture upload, draw. The enum
// values are arbitrary — the component only passes them back in.
const makeGL = () => ({
  VERTEX_SHADER: 1,
  FRAGMENT_SHADER: 2,
  COMPILE_STATUS: 3,
  LINK_STATUS: 4,
  ARRAY_BUFFER: 5,
  STATIC_DRAW: 6,
  FLOAT: 7,
  TRIANGLES: 8,
  TEXTURE_2D: 9,
  TEXTURE0: 10,
  TEXTURE_WRAP_S: 11,
  TEXTURE_WRAP_T: 12,
  TEXTURE_MIN_FILTER: 13,
  TEXTURE_MAG_FILTER: 14,
  CLAMP_TO_EDGE: 15,
  LINEAR: 16,
  RGB: 17,
  UNSIGNED_BYTE: 18,
  isContextLost: () => false,
  createShader: () => ({}),
  shaderSource: () => {},
  compileShader: () => {},
  getShaderParameter: () => true,
  getShaderInfoLog: () => '',
  deleteShader: () => {},
  createProgram: () => ({}),
  attachShader: () => {},
  linkProgram: () => {},
  getProgramParameter: () => true,
  getProgramInfoLog: () => '',
  useProgram: () => {},
  createBuffer: () => ({}),
  bindBuffer: () => {},
  bufferData: () => {},
  getAttribLocation: () => 0,
  enableVertexAttribArray: () => {},
  vertexAttribPointer: () => {},
  uniform4fv: () => {},
  uniform1i: () => {},
  uniform3fv: () => {},
  uniform1f: () => {},
  getUniformLocation: () => ({}),
  createTexture: () => ({}),
  activeTexture: () => {},
  bindTexture: () => {},
  texParameteri: () => {},
  texImage2D: () => {},
  viewport: () => {},
  drawArrays: vi.fn(),
});

afterEach(() => {
  reduced = false;
  webgl = true;
  vi.unstubAllGlobals();
});

describe('hero cinemagraph gates (HeroMedia)', () => {
  it('never mounts the canvas under reduced motion, image untouched', async () => {
    reduced = true;
    stubContext();
    const { container, getByAltText } = render(<HeroMedia {...MEDIA} />);
    expect(getByAltText('The home page still')).toBeInTheDocument();
    await waitFor(() => expect(container.querySelector('canvas')).toBeNull());
  });

  it('never mounts the canvas when WebGL cannot be created', async () => {
    webgl = false;
    stubContext();
    const { container, getByAltText } = render(<HeroMedia {...MEDIA} />);
    expect(getByAltText('The home page still')).toBeInTheDocument();
    await waitFor(() => expect(container.querySelector('canvas')).toBeNull());
  });

  it('never mounts the canvas without an authored effect', async () => {
    stubContext();
    const { container } = render(<HeroMedia {...MEDIA} effect={null} />);
    await waitFor(() => expect(container.querySelector('canvas')).toBeNull());
  });
});

describe('hero cinemagraph shaders', () => {
  it('never calls smoothstep with descending edges', () => {
    // GLSL leaves smoothstep UNDEFINED when edge0 >= edge1 (GLSL ES 3.0 §8.3),
    // and the mask edges genuinely differed across drivers — a result no
    // headless run can see. The descending form is always rewritable as an
    // inverted ascending call (Hermite: H(1-t) = 1-H(t)), so the whole shape is
    // banned at the source: no smoothstep whose second edge is its first minus
    // something (`smoothstep(x, x - f, …)`).
    const source = readFileSync(
      path.join(process.cwd(), 'src/components/case-study/HeroSceneEffect.jsx'),
      'utf8',
    );
    // Vacuity guard: the shaders are still there to inspect.
    expect(source).toContain('smoothstep(');
    expect(source).not.toMatch(/smoothstep\(\s*([^,()]+?)\s*,\s*\1\s*-/);
  });
});

describe('hero cinemagraph fail-safety (HeroSceneEffect)', () => {
  it('renders nothing when the context cannot start, and does not throw', async () => {
    stubContext();
    const { container } = render(
      <HeroSceneEffect src={MEDIA.src} width={1600} height={1000} effect={EFFECT} />,
    );
    // The canvas mounts, asks for a context, gets none, and withdraws.
    await waitFor(() => expect(container.querySelector('canvas')).toBeNull());
    expect(container).toBeEmptyDOMElement();
  });

  it('with a working context, stays hidden until its first frame is actually drawn', async () => {
    // The vacuity this replaces: a null-context stub made the component
    // withdraw the canvas, and an `if (canvas)` assertion passed without
    // testing anything. Here the context, shaders and texture all SUCCEED,
    // and the fade-in gate is pinned at each stage: no `is-live` before the
    // texture, none while the first frame is merely scheduled, and only
    // after the rAF callback has drawn does the canvas fade in — so a slow
    // texture can never flash an empty black frame over the still.
    const gl = makeGL();
    vi.spyOn(window.HTMLCanvasElement.prototype, 'getContext').mockReturnValue(gl);
    const frames = [];
    vi.stubGlobal('requestAnimationFrame', (cb) => frames.push(cb));
    vi.stubGlobal('cancelAnimationFrame', () => {});
    const images = [];
    vi.stubGlobal(
      'Image',
      class {
        constructor() {
          images.push(this);
        }
      },
    );

    const { container } = render(
      <HeroSceneEffect src={MEDIA.src} width={1600} height={1000} effect={EFFECT} />,
    );
    const canvas = container.querySelector('canvas');
    expect(canvas).not.toBeNull(); // the success path really kept the canvas
    expect(canvas.className).not.toContain('is-live');

    // The texture arrives: a frame is scheduled, but nothing is drawn yet —
    // and the canvas must still be transparent.
    expect(images).toHaveLength(1);
    await act(async () => {
      images[0].onload();
    });
    expect(gl.drawArrays).not.toHaveBeenCalled();
    expect(frames.length).toBeGreaterThan(0);
    expect(canvas.className).not.toContain('is-live');

    // The first frame runs: one draw, and only now the fade-in.
    await act(async () => {
      frames.shift()();
    });
    expect(gl.drawArrays).toHaveBeenCalledTimes(1);
    expect(canvas.className).toContain('is-live');
  });
});
