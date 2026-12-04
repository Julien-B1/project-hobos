/**
 * Cel shading for characters, their weapons and, through
 * {@link applyCelLighting} and {@link createSceneryOutlineMaterial}, the
 * scenery (terrain, blocks, water, foliage, ground decoration, props; the
 * outline on the solid layers only): two flat tones, sharp cast
 * shadows of the same colour as the shade, a shade derived from the surface
 * colour (darker, more saturated, cooled), a rim of light and a thin
 * outline that follows the colour of the texture.
 *
 * Layer: render (TSL node materials). Port of the owner's GLSL toon shader
 * (`ToonMaterial.js`, three.js `ShaderMaterial`) to node materials, which
 * `WebGPURenderer` needs. The settings are its preset "Mika and the
 * Witch's Mountain" with the owner's changes: no specular spot, outline
 * {@link OUTLINE_THICKNESS} following the colour.
 *
 * - Body ({@link createToonMaterial}): only the first directional light of
 *   the scene counts (direction, hue, cast shadow); the ambient light is
 *   ignored, the shade colour plays its part. `lit = step(N.L) x shadow`,
 *   `colour = mix(shade, albedo x light hue, lit)`, then the rim.
 *   One departure from the original, which ignored the light's intensity:
 *   the result is dimmed with the light ({@link NIGHT_FLOOR}), so
 *   characters do not glow at night next to the terrain.
 * - Outline ({@link createOutlineMaterial}): the "inverted hull", a second
 *   draw of the same mesh pushed out along its normals, back faces only,
 *   coloured per pixel from the texture ({@link OUTLINE_TONE}). One extra
 *   draw per mesh, no post-processing. The original averaged the normals
 *   of vertices sharing a position, to close the hull on hard edges; the
 *   skinned normals are used here (the character models are smooth).
 *
 * Cost per lit pixel: one texture fetch, the shadow lookups, one RGB to
 * HSL to RGB conversion. Both materials end with the scene's output
 * encoding. Neither is cut: the character is shown or hidden whole
 * (`cutSupported.ts`).
 */
import {
  attribute,
  cameraPosition,
  clamp,
  diffuseColor,
  float,
  max,
  min,
  mix,
  modelWorldMatrix,
  normalLocal,
  normalView,
  positionLocal,
  positionViewDirection,
  select,
  smoothstep,
  texture,
  uv,
  vec3,
  vec4,
} from 'three/tsl'
import {
  BackSide,
  LightingModel,
  MeshBasicNodeMaterial,
  MeshToonNodeMaterial,
  type Node,
  type NodeMaterial,
  type Side,
  type Texture,
} from 'three/webgpu'
import { encodeOutput } from '../outputEncoding'

/** How a tone is derived from the surface colour (see {@link deriveTone}). */
interface Tone {
  /** Share of the lightness removed, 0 to 1. */
  readonly darken: number
  /** Factor on the saturation. */
  readonly saturate: number
  /** Blend towards a blue-violet of the same lightness, 0 to 1. */
  readonly cool: number
}

/** Shade of a surface: soft, saturated and cool. */
const SHADE_TONE: Tone = { darken: 0.3, saturate: 1.25, cool: 0.6 }

/** Outline: very dark but still tinted (never pure black). */
const OUTLINE_TONE: Tone = { darken: 0.7, saturate: 1.15, cool: 0.4 }

/** Position of the light / shade boundary, as N.L (0: 90 degrees from the light). */
const THRESHOLD = 0
/** Half width of the boundary, as N.L. */
const SOFTNESS = 0.04

/** Share of the light's hue taken by lit surfaces (its intensity is not). */
const LIGHT_TINT = 1

/** Rim of light on lit edges: strength, and where it starts (lower: wider). */
const RIM_STRENGTH = 0.4
const RIM_START = 0.68

/** Hue of the sky that cools the shades (blue-violet), 0 to 1. */
const COOL_HUE = 0.7

/**
 * Outline thickness per unit of distance to the camera, in world units:
 * about constant on screen at any zoom.
 */
const OUTLINE_THICKNESS = 0.001

/** Light intensity (colour times intensity) at which a character is at full brightness. */
const DAYLIGHT = 2.6
/** Brightness kept under the weakest light (night). */
const NIGHT_FLOOR = 0.45

/** RGB of a hue, saturation and lightness (each 0 to 1). */
function hslToRgb(h: Node<'float'>, s: Node<'float'>, l: Node<'float'>): Node<'vec3'> {
  const k = clamp(
    h
      .add(vec3(0, 2 / 3, 1 / 3))
      .fract()
      .mul(6)
      .sub(3)
      .abs()
      .sub(1),
    0,
    1,
  )
  const chroma = float(1).sub(l.mul(2).sub(1).abs()).mul(s)
  return k.sub(0.5).mul(chroma).add(l)
}

/**
 * A tone of `base`: its lightness and saturation changed in HSL, then
 * blended in RGB towards a blue-violet of the same lightness, as if the
 * sky lit it. (Turning the hue instead sends warm colours through red and
 * magenta; a blue filter turns yellows olive.)
 */
function deriveTone(base: Node<'vec3'>, tone: Tone): Node<'vec3'> {
  const mx = max(base.r, max(base.g, base.b))
  const mn = min(base.r, min(base.g, base.b))
  const sum = mx.add(mn)
  const lightness = sum.mul(0.5)
  const delta = mx.sub(mn)
  const span = max(delta, 1e-5)
  const saturation = delta.div(
    max(select(lightness.greaterThan(0.5), float(2).sub(sum), sum), 1e-5),
  )
  // A negative hue (red, with more blue than green) wraps with fract.
  const hue = select(
    mx.equal(base.r),
    base.g.sub(base.b).div(span),
    select(
      mx.equal(base.g),
      base.b.sub(base.r).div(span).add(2),
      base.r.sub(base.g).div(span).add(4),
    ),
  )
    .div(6)
    .fract()
  const l = clamp(lightness.mul(1 - tone.darken), 0, 1)
  const toned = hslToRgb(hue, clamp(saturation.mul(tone.saturate), 0, 1), l)
  const sky = hslToRgb(float(COOL_HUE), float(0.45), l)
  return mix(toned, sky, Math.min(1, Math.max(0, tone.cool)) * 0.6)
}

/** A step at `edge`, at least `soft` wide and never thinner than a pixel. */
function aaStep(edge: number, soft: number, x: Node<'float'>): Node<'float'> {
  const w = max(float(soft), x.fwidth().mul(0.75))
  return smoothstep(float(edge).sub(w), float(edge).add(w), x)
}

/** What the lighting model reads from a light node (three.js `AnalyticLightNode`). */
interface LightNodeLike {
  /** Light colour times intensity, shadow included when it casts one. */
  readonly colorNode: Node<'vec3'>
  /** The same without the shadow; null when the light casts none. */
  readonly baseColorNode?: Node<'vec3'> | null
  /** Shadow factor, 1 in the light; null when the light casts none. */
  readonly shadowNode?: Node<'float'> | null
}

/**
 * Lighting of the toon material: the whole colour comes from the first
 * directional light; the other lights and the ambient add nothing.
 */
class CelLightingModel extends LightingModel {
  private done = false

  /**
   * @param albedo Surface colour (linear RGB).
   * @param rim Whether lit edges get the rim of light.
   */
  constructor(
    private readonly albedo: Node<'vec3'>,
    private readonly rim = true,
  ) {
    super()
  }

  override direct(input: Parameters<LightingModel['direct']>[0] & { lightNode?: unknown }): void {
    if (this.done) return
    this.done = true
    const light = input.lightNode as unknown as LightNodeLike
    const lightColor = light.baseColorNode ?? light.colorNode
    const shadowMask = light.shadowNode ?? float(1)

    const ndl = normalView.dot(input.lightDirection as Node<'vec3'>)
    // The cast shadow is thresholded too: crisp edges, same colour as the shade.
    const lit = aaStep(THRESHOLD, SOFTNESS, ndl).mul(aaStep(0.5, 0.05, shadowMask))

    const strongest = max(max(lightColor.r, lightColor.g), max(lightColor.b, 1e-4))
    const tint = mix(vec3(1, 1, 1), lightColor.div(strongest), LIGHT_TINT)
    const tones = mix(deriveTone(this.albedo, SHADE_TONE), this.albedo.mul(tint), lit)

    const brightness = mix(float(NIGHT_FLOOR), float(1), clamp(strongest.div(DAYLIGHT), 0, 1))
    const diffuse = input.reflectedLight.directDiffuse as Node<'vec3'>
    if (!this.rim) {
      diffuse.addAssign(tones.mul(brightness))
      return
    }
    // Rim of light: on the lit side, along the silhouette.
    const facing = max(normalView.dot(positionViewDirection), 0)
    const rimDot = float(1).sub(facing).mul(max(ndl, 0).pow(0.15))
    const rim = aaStep(RIM_START, 0.01, rimDot).mul(lit).mul(RIM_STRENGTH)
    diffuse.addAssign(tones.add(rim).mul(brightness))
  }

  /** Ambient light is ignored: the shade colour plays its part. */
  override indirect(): void {
    // Nothing.
  }
}

/** Toon material whose lighting is {@link CelLightingModel}. */
class CelNodeMaterial extends MeshToonNodeMaterial {
  constructor(
    private readonly albedo: Node<'vec3'>,
    side: Side,
  ) {
    super({ side })
  }

  override setupLightingModel(): LightingModel {
    return new CelLightingModel(this.albedo)
  }
}

/**
 * Give the scenery `material` the same cel lighting as the characters: two
 * tones from the first directional light, cast shadows in the shade's
 * colour, no ambient, no specular. The surface colour is the material's
 * own (`colorNode`, after its vertex colours and textures); its emissive
 * stays. No rim: it would light whole faces seen at a grazing angle.
 */
export function applyCelLighting<M extends NodeMaterial>(material: M): M {
  material.setupLightingModel = () => new CelLightingModel(diffuseColor.rgb, false)
  return material
}

/**
 * Outline material of a scenery layer drawn with `source`: the same mesh
 * pushed out along its `outlineNormal` attribute (averaged over hard
 * edges, `meshing/outlineNormals.ts`), back faces only, in a dark tone of
 * the colour `source` gives the surface. Chunk meshes have an identity
 * transform: local space is the world. The source's colour is evaluated
 * only on the pixels of the outline itself.
 */
export function createSceneryOutlineMaterial(source: NodeMaterial): MeshBasicNodeMaterial {
  const material = new MeshBasicNodeMaterial({ side: BackSide })
  material.name = `${source.name} outline`
  const surface = source.colorNode as Node<'vec3'> | null
  material.colorNode = deriveTone(surface ? surface.rgb : vec3(1, 1, 1), OUTLINE_TONE)
  const distance = positionLocal.distance(cameraPosition)
  material.positionNode = positionLocal.add(
    attribute('outlineNormal', 'vec3').mul(distance.mul(OUTLINE_THICKNESS)),
  )
  return material
}

/** Surface colour of a mesh: its texture, or white without one. */
function albedoOf(map: Texture | null): Node<'vec3'> {
  return map ? texture(map, uv()).rgb : vec3(1, 1, 1)
}

/** Toon material of a character mesh, textured with `map`. */
export function createToonMaterial(map: Texture | null, side: Side): MeshToonNodeMaterial {
  return encodeOutput(new CelNodeMaterial(albedoOf(map), side))
}

/**
 * Outline material: the mesh inflated along its normals, back faces only,
 * in a dark tone of its texture `map`.
 */
export function createOutlineMaterial(map: Texture | null): MeshBasicNodeMaterial {
  const material = new MeshBasicNodeMaterial({ side: BackSide })
  material.colorNode = deriveTone(albedoOf(map), OUTLINE_TONE)
  // positionLocal and normalLocal are already skinned here. The hull is
  // pushed in model space: the thickness is divided by the model's scale
  // (characters and weapons are scaled differently).
  const distance = modelWorldMatrix.mul(vec4(positionLocal, 1)).xyz.distance(cameraPosition)
  const modelScale = modelWorldMatrix.mul(vec4(1, 0, 0, 0)).xyz.length()
  material.positionNode = positionLocal.add(
    normalLocal.normalize().mul(distance.mul(OUTLINE_THICKNESS).div(modelScale)),
  )
  return encodeOutput(material)
}
