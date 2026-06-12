import { BlendFunction, Effect } from 'postprocessing';
import { Color, Uniform } from 'three';

// ---- grade tunables ----------------------------------------------------------
// The color identity of the game (ART-DIRECTION.md "Grading"): warm amber
// highlights vs teal-blue shadows, a filmic S-curve for punch, blacks lifted
// slightly blue (never pure black), fine grain, 1px chromatic aberration at the
// extreme edges only. Runs AFTER ACES tonemap so we grade display-referred color.
const SHADOW_TINT = new Color(0x2c4a63); // teal-blue cast pushed into the darks
const HIGHLIGHT_TINT = new Color(0xffd9a0); // amber cast pushed into the brights
const SHADOW_STRENGTH = 0.16; // how far shadows lean teal
const HIGHLIGHT_STRENGTH = 0.14; // how far highlights lean amber
const LIFT_BLUE = 0.018; // blacks lifted toward blue (no pure-black outdoors)
const CONTRAST = 0.14; // filmic S-curve amount around 0.5
const SATURATION = 1.1; // global pop (amber/blue read stronger)
const GRAIN = 0.035; // film grain amplitude — just perceptible at 100%
const ABERRATION = 0.0012; // chromatic split — extreme corners only, suppressed on blown highlights
// ------------------------------------------------------------------------------

const FRAG = /* glsl */ `
uniform vec3 uShadowTint;
uniform vec3 uHighlightTint;
uniform float uShadowStr;
uniform float uHighlightStr;
uniform float uLiftBlue;
uniform float uContrast;
uniform float uSaturation;
uniform float uGrain;
uniform float uAberration;

float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }

// cheap hash for film grain
float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  // --- chromatic aberration: sample R/B offset along the radial vector, edges only ---
  vec2 dir = uv - 0.5;
  float r2 = dot(dir, dir);              // 0 at center, ~0.5 at corners
  float edge = smoothstep(0.40, 0.62, r2); // gate hard: extreme corners only
  vec3 color = inputColor.rgb;
  // Suppress aberration on bright pixels — splitting a blown sun fringes it magenta/green.
  float bright = smoothstep(0.7, 0.95, luma(inputColor.rgb));
  float ab = uAberration * edge * (1.0 - bright);
  if (ab > 0.0) {
    vec2 off = dir * ab;
    color.r = texture2D(inputBuffer, uv + off).r;
    color.b = texture2D(inputBuffer, uv - off).b;
  }

  float l = luma(color);

  // --- split tone: blend toward teal in shadows, amber in highlights ---
  float shadowW = pow(1.0 - clamp(l, 0.0, 1.0), 2.0);
  float highW = pow(clamp(l, 0.0, 1.0), 2.0);
  color = mix(color, color * (1.0 + (uShadowTint - 0.5)), shadowW * uShadowStr);
  color = mix(color, color * (1.0 + (uHighlightTint - 0.5)), highW * uHighlightStr);

  // --- lift blacks slightly blue (never pure black outdoors) ---
  color += vec3(0.0, uLiftBlue * 0.4, uLiftBlue) * shadowW;

  // --- filmic S-curve contrast around 0.5 ---
  color = mix(color, smoothstep(0.0, 1.0, color), uContrast);

  // --- saturation ---
  float g = luma(color);
  color = mix(vec3(g), color, uSaturation);

  // --- film grain (luminance-coupled so flats stay clean, mids get texture) ---
  float n = hash(uv * resolution.xy + fract(time) * 91.7) - 0.5;
  color += n * uGrain * (0.4 + 0.6 * (1.0 - abs(g - 0.5) * 2.0));

  outputColor = vec4(clamp(color, 0.0, 1.0), inputColor.a);
}
`;

/** Single-pass cinematic color grade: split-tone (teal shadows / amber
 *  highlights), blue-lifted blacks, filmic S-curve, saturation, film grain, and
 *  a radius-gated chromatic aberration. Cheap — one extra texture fetch pair for
 *  the aberration, the rest is ALU. Placed after the ACES tonemap so it operates
 *  on display-referred color. `inputBuffer`/`time`/`resolution` are provided by
 *  postprocessing's EffectMaterial. */
export class GradeEffect extends Effect {
  constructor() {
    super('GradeEffect', FRAG, {
      blendFunction: BlendFunction.NORMAL,
      uniforms: new Map<string, Uniform>([
        ['uShadowTint', new Uniform(SHADOW_TINT.clone())],
        ['uHighlightTint', new Uniform(HIGHLIGHT_TINT.clone())],
        ['uShadowStr', new Uniform(SHADOW_STRENGTH)],
        ['uHighlightStr', new Uniform(HIGHLIGHT_STRENGTH)],
        ['uLiftBlue', new Uniform(LIFT_BLUE)],
        ['uContrast', new Uniform(CONTRAST)],
        ['uSaturation', new Uniform(SATURATION)],
        ['uGrain', new Uniform(GRAIN)],
        ['uAberration', new Uniform(ABERRATION)],
      ]),
    });
  }

  /**
   * Evo-mode grain override: the darker evo sky makes the default grain amplitude
   * (0.035) visible as a noise band. Call with a lower value for evo; restore to
   * GRAIN (0.035) when returning to hunt. Hunt look is byte-identical at GRAIN default.
   */
  setGrain(value: number): void {
    const u = this.uniforms.get('uGrain');
    if (u) u.value = value;
  }
}
