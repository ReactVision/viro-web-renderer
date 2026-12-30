import type { ViroWebModule } from "./types.js";

/** Opaque handle to a native scene-graph object (node/geometry/material). 0 = invalid. */
export type ViroHandle = number;

export const VIRO_INVALID_HANDLE = 0;

/** Mirrors VROLightingModel in the renderer (VROMaterial.h). */
export enum ViroLightingModel {
  Constant = 0,
  Lambert = 1,
  Blinn = 2,
  Phong = 3,
  PhysicallyBased = 4,
}

/** Texture channel on a material (matches viroSetMaterialTexture in VROSceneWeb.cpp). */
/** Native's stereoMode prop values. */
export type ViroStereoMode = "None" | "LeftRight" | "RightLeft" | "TopBottom" | "BottomTop";
// In VROStereoMode's order, which starts at 1.
const STEREO_MODES: ViroStereoMode[] = ["None", "LeftRight", "RightLeft", "TopBottom", "BottomTop"];

export enum ViroTextureChannel {
  Diffuse = 0,
  Specular = 1,
  Normal = 2,
  Roughness = 3,
  Metalness = 4,
  AmbientOcclusion = 5,
  /** Needs supportsEmissionAndReflection. */
  Emission = 6,
  /** A cube texture (createTextureCubeRGBA). Needs supportsEmissionAndReflection. */
  Reflective = 7,
}

/** Mirrors VROWrapMode (VROTexture.h). */
export enum ViroWrapMode {
  Clamp = 0,
  Repeat = 1,
  ClampToBorder = 2,
  Mirror = 3,
}

/** Mirrors VROFilterMode (VROTexture.h). */
export enum ViroFilterMode {
  None = 0,
  Nearest = 1,
  Linear = 2,
}

/** Mirrors VROCullMode (VROMaterial.h). */
export enum ViroCullMode {
  Back = 0,
  Front = 1,
  None = 2,
}

/** Mirrors VROBlendMode (VROMaterial.h) subset exposed to web. */
export enum ViroBlendMode {
  None = 0,
  Alpha = 1,
  Add = 2,
  Multiply = 3,
  Subtract = 4,
  Screen = 5,
}

/** Bits of VROColorMask (VRODriver.h); combine with `|`. */
export enum ViroColorWriteMask {
  None = 0,
  Red = 1,
  Green = 2,
  Blue = 4,
  Alpha = 8,
  All = 15,
}

/** Mirrors VROShaderEntryPoint (VROShaderModifier.h). Unknown strings fall back to "fragment". */
export type ViroShaderEntryPoint =
  | "geometry"
  | "vertex"
  | "surface"
  | "fragment"
  | "lightingModel"
  | "image";

/** Text horizontal alignment (mirrors VROTextHorizontalAlignment). */
export enum ViroTextOuterStroke {
  None = 0,
  Outline = 1,
  DropShadow = 2,
}

/** What createStyledText adds to createText, with ViroText's defaults when left out. */
export interface ViroTextStyle {
  /** Comma-separated families, tried in order; a family this build lacks draws in Roboto. */
  typefaces?: string;
  /** 100 to 900. Faces other than the regular one need ViroWebRenderer.loadTextFace first. */
  weight?: number;
  italic?: boolean;
  /** Depth of 3D text; 0 draws flat text. */
  extrusion?: number;
  stroke?: ViroTextOuterStroke;
  /** In glyph pixels, as native takes it. */
  strokeWidth?: number;
  strokeColor?: { r: number; g: number; b: number; a: number };
}

export enum ViroTextHorizontalAlignment {
  Left = 0,
  Right = 1,
  Center = 2,
}
/** Text vertical alignment (mirrors VROTextVerticalAlignment). */
export enum ViroTextVerticalAlignment {
  Top = 0,
  Bottom = 1,
  Center = 2,
}
/** Line break mode (mirrors VROLineBreakMode). */
export enum ViroLineBreakMode {
  WordWrap = 0,
  CharWrap = 1,
  Justify = 2,
  None = 3,
}
/** Text clip mode (mirrors VROTextClipMode). */
export enum ViroTextClipMode {
  ClipToBounds = 0,
  None = 1,
}

/** Rigid body kind (mirrors VROPhysicsBody::VROPhysicsBodyType). */
export enum ViroPhysicsBodyType {
  Static = 0,
  Kinematic = 1,
  Dynamic = 2,
}

/**
 * Collider shape (mirrors VROPhysicsShape::VROShapeType).
 *
 * `Infer` is the absence of a shape, not a shape: virocore then fits one to the
 * node's own bounding box and applies its world scale, which is what the editors
 * measure. Sending a unit box instead is what used to give a 0.4 m model a 1 m
 * collider and stand it off the ground.
 */
export enum ViroPhysicsShapeType {
  Infer = -1,
  Sphere = 2,
  /** params are the full width, height and length; virocore halves them. */
  Box = 3,
  /**
   * Parts flattened into `params`, VIRO_COMPOUND_CHILD_STRIDE floats each:
   * the part type (0 box, 1 sphere), then the box's three spans or the sphere's
   * radius in the first of those three slots, then the part's position relative
   * to the node. A part's rotation is not carried — virocore has nowhere to put
   * it, so a rotated part is placed unrotated rather than silently misplaced.
   */
  Compound = 5,
}

/** VROPhysicsShape::kCompoundChildStride. */
export const VIRO_COMPOUND_CHILD_STRIDE = 7;

/** A collision, as the physics world reports it. Tags are node tags. */
/** A camera frame's planes inside one buffer, for updateTextureFromPlanes. */
export interface ViroYuvPlanes {
  width: number;
  height: number;
  /** One interleaved chroma plane (NV12); otherwise separate U and V planes. */
  nv12: boolean;
  /** Y, then the chroma plane or planes, as VideoFrame.copyTo returns them. */
  layout: { offset: number; stride: number }[];
  fullRange: boolean;
  /** 0 = BT.601, 1 = BT.709, 2 = BT.2020. */
  matrix: number;
  /**
   * Quarter turns clockwise that make the planes upright (default 0). The
   * texture comes out upright, so an odd count gives it height x width.
   */
  turns?: number;
}

export interface ViroCollision {
  tag: string;
  otherTag: string;
  point: [number, number, number];
  normal: [number, number, number];
}

/** A burst of particles, as ViroParticleEmitter's `emissionBurst` entries. */
export interface ViroParticleBurst {
  /** What `start` and `interval` count: milliseconds, or metres the emitter travelled. */
  factor: "time" | "distance";
  start: number;
  interval: number;
  min: number;
  max: number;
  cycles: number;
}

/** Live emitter settings; an absent key leaves the emitter as it is. */
export interface ViroParticleEmitterConfig {
  delay?: number;
  duration?: number;
  loop?: boolean;
  fixedToEmitter?: boolean;
  /** A material blend mode name: "Add", "Alpha", "Multiply", "Subtract", "Screen" or "None". */
  blendMode?: string;
  /** -1 turns bloom off. */
  bloomThreshold?: number;
  emissionRatePerSecond?: [number, number];
  emissionRatePerMeter?: [number, number];
  particleLifetime?: [number, number];
  maxParticles?: number;
  velocity?: { min: [number, number, number]; max: [number, number, number] };
  spawnVolume?: { shape: ViroParticleSpawnShape; params: number[]; onSurface: boolean };
  bursts?: ViroParticleBurst[];
  /** null clears it. */
  explosion?: { position: [number, number, number]; impulse: number; deceleration?: number } | null;
  /** Restart the emission cycle; true also drops the live particles. */
  reset?: boolean;
}

/** A force on a physics body, at `position` from its centre. */
export interface ViroPhysicsForce {
  value: [number, number, number];
  position?: [number, number, number];
}

/** Free axis for a billboard constraint (mirrors VROBillboardAxis). */
export enum ViroBillboardAxis {
  X = 0,
  Y = 1,
  Z = 2,
  All = 3,
}

/** Particle spawn-volume shape (mirrors VROParticleSpawnVolume::Shape). */
export enum ViroParticleSpawnShape {
  Box = 0,
  Sphere = 1,
  Point = 2,
}

/** Which of a particle's visual properties a modifier drives. */
export enum ViroParticleProperty {
  /** Opacity. Only the x component is read. */
  Alpha = 0,
  /** Colour, as rgb in 0..1. */
  Color = 1,
  Scale = 2,
  /** Radians. */
  Rotation = 3,
}

/** What a particle modifier interpolates against over the particle's life. */
export enum ViroParticleFactor {
  Time = 0,
  Distance = 1,
  Velocity = 2,
}

/**
 * Floats per interpolation point in a modifier's flattened interval list:
 * startFactor, endFactor, then the target x, y, z.
 */
export const VIRO_PARTICLE_INTERVAL_STRIDE = 5;

/** AR tracking state (mirrors VROARTrackingState in VROARCamera.h). */
export enum ViroTrackingState {
  Unavailable = 1,
  Limited = 2,
  Normal = 3,
}

/** Easing for declarative animations (matches easingValue in VROSceneWeb.cpp). */
export enum ViroEasing {
  Linear = 0,
  EaseIn = 1,
  EaseOut = 2,
  EaseInEaseOut = 3,
  Bounce = 4,
  PowerDecel = 5,
}

/** Model container format for loadModel (matches viroLoadModel in VROSceneWeb.cpp). */
export enum ViroModelFormat {
  GLB = 0,
  GLTF = 1,
  VRX = 2,
  /** Needs its companion .mtl (and any textures it names) passed as resources. */
  OBJ = 3,
}

/** Mirrors VROLightType (VROLight.h). */
export enum ViroLightType {
  Ambient = 0,
  Directional = 1,
  Omni = 2,
  Spot = 3,
}

/** Mirrors VROEventDelegate::EventAction (VROEventDelegate.h). */
export enum ViroEventAction {
  Hover = 1,
  Click = 2,
  Touch = 3,
  Fuse = 9,
  Pinch = 10,
  Rotate = 11,
}

/** Mirrors VROEventDelegate::PinchState and RotateState. */
export enum ViroGestureState {
  Start = 1,
  Move = 2,
  End = 3,
}

/** Mirrors VROEventDelegate::ClickState. */
export enum ViroClickState {
  ClickDown = 1,
  ClickUp = 2,
  Clicked = 3,
}

/** Handlers for a node's model animation lifecycle. */
export interface ViroAnimationHandlers {
  onStart?: () => void;
  onFinish?: () => void;
}

/** Handlers a node registers for its events. position is world-space [x,y,z], or [] for the background. */
export interface ViroNodeEventHandlers {
  onClick?: (clickState: ViroClickState, source: number, position: number[]) => void;
  onHover?: (isHovering: boolean, source: number, position: number[]) => void;
  /** scale is cumulative from 1 at the start. */
  onPinch?: (state: ViroGestureState, scale: number, source: number) => void;
  /** Radians, counterclockwise on screen, cumulative from 0 at the start. */
  onRotate?: (state: ViroGestureState, radians: number, source: number) => void;
  /** The gaze (screen centre) stayed on the node for its time to fuse. */
  onFuse?: (source: number) => void;
}

/**
 * Handlers for the ViroController, which receives every click, pinch, rotate and
 * fuse, including clicks on the background. position is [] when nothing was hit.
 */
export interface ViroControllerEventHandlers {
  onClick?: (clickState: ViroClickState, source: number, position: number[]) => void;
  onPinch?: (state: ViroGestureState, scale: number, source: number) => void;
  /** Radians, counterclockwise on screen, cumulative from 0 at the start. */
  onRotate?: (state: ViroGestureState, radians: number, source: number) => void;
  onFuse?: (source: number) => void;
}

/** A node's last-frame world transform; rotation in degrees. */
export interface ViroNodeTransform {
  position: [number, number, number];
  rotation: [number, number, number];
  scale: [number, number, number];
}

/** A node's and its subtree's bounding box. */
export interface ViroBoundingBox {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
}

/**
 * Typed, ergonomic facade over the WASM scene-graph C API. The TS bridge
 * reconciler drives these methods; handles are opaque ints owned by the WASM
 * module (see VROSceneWeb.cpp). Grouped by object kind for clarity.
 */
export class ViroSceneApi {
  constructor(private readonly m: ViroWebModule) {}

  private portalHandlers: Map<ViroHandle, (entered: boolean) => void> | null = null;

  // --- Nodes ---
  getRootNode(): ViroHandle {
    return this.m.viroGetRootNode();
  }
  createNode(): ViroHandle {
    return this.m.viroCreateNode();
  }
  setNodePosition(node: ViroHandle, x: number, y: number, z: number): void {
    this.m.viroSetNodePosition(node, x, y, z);
  }
  setNodeRotation(node: ViroHandle, x: number, y: number, z: number): void {
    this.m.viroSetNodeRotation(node, x, y, z);
  }
  setNodeScale(node: ViroHandle, x: number, y: number, z: number): void {
    this.m.viroSetNodeScale(node, x, y, z);
  }
  setNodeOpacity(node: ViroHandle, opacity: number): void {
    this.m.viroSetNodeOpacity(node, opacity);
  }
  setNodeVisible(node: ViroHandle, visible: boolean): void {
    this.m.viroSetNodeVisible(node, visible);
  }
  /** A node that is not selectable is skipped by taps and hit tests, along with its whole subtree. */
  setNodeSelectable(node: ViroHandle, selectable: boolean): void {
    this.m.viroSetNodeSelectable(node, selectable);
  }
  /** Node-local point the rotation turns about. False on a binary without pivots. */
  setNodeRotationPivot(node: ViroHandle, x: number, y: number, z: number): boolean {
    if (typeof this.m.viroSetNodeRotationPivot !== "function") return false;
    this.m.viroSetNodeRotationPivot(node, x, y, z);
    return true;
  }
  /** Node-local point the scale grows from. False on a binary without pivots. */
  setNodeScalePivot(node: ViroHandle, x: number, y: number, z: number): boolean {
    if (typeof this.m.viroSetNodeScalePivot !== "function") return false;
    this.m.viroSetNodeScalePivot(node, x, y, z);
    return true;
  }
  /**
   * Hit tests the node's triangles rather than its bounding box, for its whole
   * subtree. False on a binary without it.
   */
  setNodeHighAccuracyEvents(node: ViroHandle, enabled: boolean): boolean {
    if (typeof this.m.viroSetNodeHighAccuracyEvents !== "function") return false;
    this.m.viroSetNodeHighAccuracyEvents(node, enabled);
    return true;
  }
  setNodeGeometry(node: ViroHandle, geometry: ViroHandle): void {
    this.m.viroSetNodeGeometry(node, geometry);
  }
  addChildNode(parent: ViroHandle, child: ViroHandle): void {
    this.m.viroAddChildNode(parent, child);
  }
  removeNodeFromParent(node: ViroHandle): void {
    this.m.viroRemoveNodeFromParent(node);
  }
  destroyNode(node: ViroHandle): void {
    this.m.viroDestroyNode(node);
  }
  setNodeEventEnabled(node: ViroHandle, action: ViroEventAction, enabled: boolean): void {
    this.m.viroSetNodeEventEnabled(node, action, enabled);
  }
  /** Drawn-last wins among equal-depth fragments. Mirrors the native prop. */
  setNodeRenderingOrder(node: ViroHandle, order: number): void {
    if (typeof this.m.viroSetNodeRenderingOrder !== "function") return;
    this.m.viroSetNodeRenderingOrder(node, order);
  }
  /**
   * A light lights this node only where their masks intersect. `recursive`
   * matters for a loaded model, whose geometry is on children rather than on
   * the handle the caller owns.
   */
  setNodeLightReceivingBitMask(node: ViroHandle, mask: number, recursive = true): void {
    if (typeof this.m.viroSetNodeLightReceivingBitMask !== "function") return;
    this.m.viroSetNodeLightReceivingBitMask(node, mask, recursive);
  }
  setNodeShadowCastingBitMask(node: ViroHandle, mask: number, recursive = true): void {
    if (typeof this.m.viroSetNodeShadowCastingBitMask !== "function") return;
    this.m.viroSetNodeShadowCastingBitMask(node, mask, recursive);
  }
  /** Turn the node to face the camera about `axis`, or null to stop. */
  setNodeBillboard(node: ViroHandle, axis: ViroBillboardAxis | null): void {
    if (typeof this.m.viroSetNodeBillboard !== "function") return;
    this.m.viroSetNodeBillboard(node, axis ?? -1);
  }
  /**
   * The node's world position, or null on a binary that cannot report it.
   *
   * Null rather than the origin on purpose: a caller measuring a distance has to
   * be able to tell "at the origin" from "unknown", and treating the second as
   * the first fires proximity triggers that should not have fired.
   */
  getNodeWorldPosition(node: ViroHandle): [number, number, number] | null {
    if (typeof this.m.viroGetNodeWorldPosition !== "function") return null;
    const p = this.m.viroGetNodeWorldPosition(node);
    if (!p || p.length < 3) return null;
    return [p[0]!, p[1]!, p[2]!];
  }
  /**
   * Last frame's world transform, decomposed as native's getTransformAsync does,
   * or null on a binary without it. Zero until the node has been drawn once.
   */
  getNodeWorldTransform(node: ViroHandle): ViroNodeTransform | null {
    const t = this.m.viroGetNodeWorldTransform?.(node);
    if (!t || t.length < 9) return null;
    return {
      position: [t[0]!, t[1]!, t[2]!],
      rotation: [t[3]!, t[4]!, t[5]!],
      scale: [t[6]!, t[7]!, t[8]!],
    };
  }
  /** The node's and its subtree's box, or null on a binary without it. */
  getNodeBoundingBox(node: ViroHandle): ViroBoundingBox | null {
    const b = this.m.viroGetNodeBoundingBox?.(node);
    if (!b || b.length < 6) return null;
    return { minX: b[0]!, maxX: b[1]!, minY: b[2]!, maxY: b[3]!, minZ: b[4]!, maxZ: b[5]! };
  }
  /** How long the gaze must rest on the node before onFuse; virocore's default is 2000 ms. */
  setNodeTimeToFuse(node: ViroHandle, millis: number): void {
    this.m.viroSetNodeTimeToFuse?.(node, millis);
  }
  /** False on a binary without pinch, rotate, fuse and the node transform reads. */
  get supportsGestures(): boolean {
    return typeof this.m.viroOnPinch === "function";
  }
  /** False on a binary without the ViroController delegate. */
  get supportsController(): boolean {
    return typeof this.m.viroSetControllerEventEnabled === "function";
  }
  /** Switches one event on the ViroController delegate; false on a binary without it. */
  setControllerEventEnabled(action: ViroEventAction, enabled: boolean): boolean {
    if (typeof this.m.viroSetControllerEventEnabled !== "function") return false;
    this.m.viroSetControllerEventEnabled(action, enabled);
    return true;
  }

  // --- Geometries ---
  createBox(width: number, height: number, length: number): ViroHandle {
    return this.m.viroCreateBox(width, height, length);
  }
  createSphere(radius: number): ViroHandle {
    return this.m.viroCreateSphere(radius);
  }
  /** createSphere with segment counts and facing. 0 when the wasm predates it. */
  createSphereEx(
    radius: number,
    widthSegments: number,
    heightSegments: number,
    facesOutward: boolean,
  ): ViroHandle {
    if (typeof this.m.viroCreateSphereEx !== "function") return 0;
    return this.m.viroCreateSphereEx(radius, widthSegments, heightSegments, facesOutward);
  }
  createSurface(width: number, height: number): ViroHandle {
    return this.m.viroCreateSurface(width, height);
  }
  /**
   * A surface whose texture is cropped to [u0,v0]-[u1,v1] rather than stretched
   * over the whole quad — what imageClipMode ClipToBounds does on a device.
   * Falls back to the uncropped surface on a binary without it, which is the
   * picture whole and the wrong size rather than no picture at all.
   */
  createSurfaceUV(
    width: number,
    height: number,
    u0: number,
    v0: number,
    u1: number,
    v1: number,
  ): ViroHandle {
    if (typeof this.m.viroCreateSurfaceUV !== "function") {
      return this.m.viroCreateSurface(width, height);
    }
    return this.m.viroCreateSurfaceUV(width, height, u0, v0, u1, v1);
  }
  createText(
    text: string,
    width: number,
    height: number,
    fontSize: number,
    hAlign: ViroTextHorizontalAlignment,
    vAlign: ViroTextVerticalAlignment,
    lineBreak: ViroLineBreakMode,
    clipMode: ViroTextClipMode,
    maxLines: number,
    color: { r: number; g: number; b: number; a: number },
  ): ViroHandle {
    return this.m.viroCreateText(
      text,
      width,
      height,
      fontSize,
      hAlign,
      vAlign,
      lineBreak,
      clipMode,
      maxLines,
      color.r,
      color.g,
      color.b,
      color.a,
    );
  }
  /** False on a binary without styled text, where createStyledText draws plain text. */
  get supportsTextStyle(): boolean {
    return typeof this.m.viroCreateStyledText === "function";
  }
  createStyledText(
    text: string,
    width: number,
    height: number,
    fontSize: number,
    hAlign: ViroTextHorizontalAlignment,
    vAlign: ViroTextVerticalAlignment,
    lineBreak: ViroLineBreakMode,
    clipMode: ViroTextClipMode,
    maxLines: number,
    color: { r: number; g: number; b: number; a: number },
    style: ViroTextStyle,
  ): ViroHandle {
    if (typeof this.m.viroCreateStyledText !== "function") {
      return this.createText(text, width, height, fontSize, hAlign, vAlign, lineBreak, clipMode, maxLines, color);
    }
    return this.m.viroCreateStyledText(text, {
      ...style,
      width,
      height,
      fontSize,
      hAlign,
      vAlign,
      lineBreak,
      clipMode,
      maxLines,
      color,
    });
  }
  /** points: flat [x,y,z, …]. */
  createPolyline(points: Float32Array | number[], thickness: number): ViroHandle {
    return this.m.viroCreatePolyline(points, thickness);
  }
  /** points: flat [x,y,z, …] perimeter. */
  createPolygon(points: Float32Array | number[]): ViroHandle {
    return this.m.viroCreatePolygon(points);
  }
  /**
   * createPolygon with holes (each a flat [x,y,z, …] list) and the UV rectangle
   * [u0, v0, u1, v1]. 0 when the wasm predates it.
   */
  createPolygonEx(
    points: Float32Array | number[],
    holes: (Float32Array | number[])[],
    uv: [number, number, number, number],
  ): ViroHandle {
    if (typeof this.m.viroCreatePolygonEx !== "function") return 0;
    return this.m.viroCreatePolygonEx(points, holes, uv[0], uv[1], uv[2], uv[3]);
  }
  /** Custom mesh. normals/texcoords may be empty; indices are triangles. */
  createGeometry(
    vertices: Float32Array | number[],
    normals: Float32Array | number[],
    texcoords: Float32Array | number[],
    indices: Uint32Array | number[],
  ): ViroHandle {
    return this.m.viroCreateGeometry(vertices, normals, texcoords, indices);
  }
  setGeometryMaterial(geometry: ViroHandle, material: ViroHandle): void {
    this.m.viroSetGeometryMaterial(geometry, material);
  }
  /**
   * Custom mesh with one element per submesh, each taking the material at its
   * own index. 0 when the wasm predates submeshes or nothing was built.
   */
  createGeometrySubmeshes(
    vertices: Float32Array | number[],
    normals: Float32Array | number[],
    texcoords: Float32Array | number[],
    submeshes: number[][],
  ): ViroHandle {
    if (typeof this.m.viroCreateGeometrySubmeshes !== "function") return 0;
    return this.m.viroCreateGeometrySubmeshes(
      vertices,
      normals,
      texcoords,
      submeshes.flat(),
      submeshes.map((indices) => indices.length),
    );
  }
  /** Every material at once (a box takes one per face). False when unsupported. */
  setGeometryMaterials(geometry: ViroHandle, materials: ViroHandle[]): boolean {
    if (typeof this.m.viroSetGeometryMaterials !== "function") return false;
    this.m.viroSetGeometryMaterials(geometry, materials);
    return true;
  }
  destroyGeometry(geometry: ViroHandle): void {
    this.m.viroDestroyGeometry(geometry);
  }

  // --- Materials ---
  createMaterial(): ViroHandle {
    return this.m.viroCreateMaterial();
  }
  setMaterialDiffuseColor(
    material: ViroHandle,
    r: number,
    g: number,
    b: number,
    a: number,
  ): void {
    this.m.viroSetMaterialDiffuseColor(material, r, g, b, a);
  }
  /** False on a wasm without setMaterialEmissionColor and the Emission and Reflective texture channels. */
  get supportsEmissionAndReflection(): boolean {
    return typeof this.m.viroSetMaterialEmissionColor === "function";
  }
  /** Black (the default) emits nothing, and also blacks out an Emission texture, which it scales. False on an older wasm. */
  setMaterialEmissionColor(material: ViroHandle, r: number, g: number, b: number): boolean {
    if (typeof this.m.viroSetMaterialEmissionColor !== "function") return false;
    this.m.viroSetMaterialEmissionColor(material, r, g, b);
    return true;
  }
  setMaterialLightingModel(material: ViroHandle, model: ViroLightingModel): void {
    this.m.viroSetMaterialLightingModel(material, model);
  }
  setMaterialShininess(material: ViroHandle, shininess: number): void {
    this.m.viroSetMaterialShininess(material, shininess);
  }
  setMaterialFresnelExponent(material: ViroHandle, fresnel: number): void {
    this.m.viroSetMaterialFresnelExponent(material, fresnel);
  }
  setMaterialRoughness(material: ViroHandle, roughness: number): void {
    this.m.viroSetMaterialRoughness(material, roughness);
  }
  setMaterialMetalness(material: ViroHandle, metalness: number): void {
    this.m.viroSetMaterialMetalness(material, metalness);
  }
  setMaterialDiffuseIntensity(material: ViroHandle, intensity: number): void {
    this.m.viroSetMaterialDiffuseIntensity(material, intensity);
  }
  setMaterialCullMode(material: ViroHandle, mode: ViroCullMode): void {
    this.m.viroSetMaterialCullMode(material, mode);
  }
  setMaterialBlendMode(material: ViroHandle, mode: ViroBlendMode): void {
    this.m.viroSetMaterialBlendMode(material, mode);
  }
  setMaterialWritesToDepthBuffer(material: ViroHandle, writes: boolean): void {
    this.m.viroSetMaterialWritesToDepthBuffer(material, writes);
  }
  setMaterialReadsFromDepthBuffer(material: ViroHandle, reads: boolean): void {
    this.m.viroSetMaterialReadsFromDepthBuffer(material, reads);
  }
  /**
   * False on a binary without the four setters below, where they do nothing:
   * alpha, bloom threshold, colour write mask and chroma key.
   */
  get supportsMaterialEffects(): boolean {
    return typeof this.m.viroSetMaterialTransparency === "function";
  }
  /** 0 to 1, multiplied with the diffuse colour's alpha and the node's opacity. */
  setMaterialAlpha(material: ViroHandle, alpha: number): void {
    this.m.viroSetMaterialTransparency?.(material, alpha);
  }
  /** Under 0 (the default, -1) keeps the material out of the bloom pass. */
  setMaterialBloomThreshold(material: ViroHandle, threshold: number): void {
    this.m.viroSetMaterialBloomThreshold?.(material, threshold);
  }
  setMaterialColorWriteMask(material: ViroHandle, mask: ViroColorWriteMask | number): void {
    this.m.viroSetMaterialColorWriteMask?.(material, mask);
  }
  /** Pixels near `color` are discarded; null turns the filter off. */
  setMaterialChromaKey(material: ViroHandle, color: { r: number; g: number; b: number } | null): void {
    this.m.viroSetMaterialChromaKey?.(material, color !== null, color?.r ?? 0, color?.g ?? 1, color?.b ?? 0);
  }
  /** False on a WASM build from before setMaterialChromaKeyRange. */
  get supportsChromaKeyRange(): boolean {
    return typeof this.m.viroSetMaterialChromaKeyRange === "function";
  }
  /** How near a color must be to the key to disappear, and how much further it keeps fading (both 0.1 by default). */
  setMaterialChromaKeyRange(material: ViroHandle, threshold: number, smoothing: number): void {
    this.m.viroSetMaterialChromaKeyRange?.(material, threshold, smoothing);
  }
  // shaderCode should already have any `uniforms` declarations prepended
  // (uniforms + "\n" + body) — the caller owns that concatenation, same as
  // MaterialManager.java::parseShaderModifiers on Android.
  addMaterialShaderModifier(
    material: ViroHandle,
    entryPoint: ViroShaderEntryPoint,
    shaderCode: string,
    varyings?: string[],
    requiresSceneDepth = false,
    requiresCameraTexture = false,
  ): void {
    this.m.viroAddMaterialShaderModifier(
      material,
      entryPoint,
      shaderCode,
      varyings,
      requiresSceneDepth,
      requiresCameraTexture,
    );
  }
  removeAllMaterialShaderModifiers(material: ViroHandle): void {
    this.m.viroRemoveAllMaterialShaderModifiers(material);
  }
  // Dynamic shader-uniform updates. The uniform must be declared in a
  // shaderModifier already applied to this material (addMaterialShaderModifier)
  // for these to have any visible effect — same rule as native.
  setMaterialShaderUniformFloat(material: ViroHandle, name: string, value: number): void {
    this.m.viroSetMaterialShaderUniformFloat(material, name, value);
  }
  setMaterialShaderUniformVec2(material: ViroHandle, name: string, x: number, y: number): void {
    this.m.viroSetMaterialShaderUniformVec2(material, name, x, y);
  }
  setMaterialShaderUniformVec3(material: ViroHandle, name: string, x: number, y: number, z: number): void {
    this.m.viroSetMaterialShaderUniformVec3(material, name, x, y, z);
  }
  setMaterialShaderUniformVec4(material: ViroHandle, name: string, x: number, y: number, z: number, w: number): void {
    this.m.viroSetMaterialShaderUniformVec4(material, name, x, y, z, w);
  }
  setMaterialShaderUniformMat4(material: ViroHandle, name: string, matrix: Float32Array | number[]): void {
    this.m.viroSetMaterialShaderUniformMat4(material, name, matrix);
  }
  setMaterialShaderUniformTexture(material: ViroHandle, name: string, texture: ViroHandle): void {
    this.m.viroSetMaterialShaderUniformTexture(material, name, texture);
  }
  /**
   * Merge `material` onto everything `node` draws: itself and, when `recursive`
   * (the default), its whole subtree; with `recursive` false only the node's own
   * geometry. The counterpart of the native bridges' `shaderOverrides` prop, with the same
   * merge: each drawn material keeps its own colours and textures and takes the
   * override's lighting model, shininess, blend mode, transparency mode, cull
   * mode and two depth flags, plus its shader modifiers and uniforms.
   *
   * For a loaded model rather than a geometry built here: `setGeometryMaterial`
   * needs a geometry handle, and a model's geometry belongs to the loader, not
   * to the caller. Re-applying is safe — each call merges onto the materials the
   * node had before the first override, not onto the previous merge.
   */
  applyShaderOverride(node: ViroHandle, material: ViroHandle, recursive = true): boolean {
    // The binary is a build output of another repo and is routinely older than
    // this file. Calling straight through would throw on a module that predates
    // the export and take the whole scene down over a material; returning false
    // leaves the model with its own materials, which is what it had anyway.
    if (typeof this.m.viroApplyShaderOverride !== "function") {
      return false;
    }
    this.m.viroApplyShaderOverride(node, material, recursive);
    return true;
  }
  /**
   * Replace the shader overrides on everything `node` draws with `materials`,
   * merged in that order onto the materials its meshes draw at the time of the
   * call (the same merge as `applyShaderOverride`). An empty list puts back the
   * materials the previous call merged onto.
   *
   * Call it again after giving the node new materials or a new geometry: unlike
   * `applyShaderOverride`, whose baseline is fixed at its first call, this reads
   * the baseline afresh each time, and a mesh whose materials were replaced since
   * the last call keeps the new ones instead of having the old ones put back.
   * `recursive` (default true) reaches the node's whole subtree; false limits
   * the overrides to the node's own geometry, as the native `shaderOverrides`
   * prop does on every component but `Viro3DObject`.
   * False on a binary without `viroSetShaderOverrides`, which changes nothing.
   */
  setShaderOverrides(node: ViroHandle, materials: ViroHandle[], recursive = true): boolean {
    if (typeof this.m.viroSetShaderOverrides !== "function") {
      return false;
    }
    this.m.viroSetShaderOverrides(node, materials, recursive);
    return true;
  }
  destroyMaterial(material: ViroHandle): void {
    this.m.viroDestroyMaterial(material);
  }

  // --- Post-processing effects ---
  //
  // All four open on, and the choreographer degrades whatever the driver cannot
  // do. The native scene navigators expose the same four as props; a caller that
  // switches HDR and bloom off here is matching what a device is told to do,
  // which is the difference these exist to close.
  //
  // The return is the state after the call, not whether the call was understood:
  // asking for HDR where the driver has no float colour buffers leaves it off.
  // A binary that predates these reports false and stays as it was.
  setHDREnabled(enabled: boolean): boolean {
    if (typeof this.m.viroSetHDREnabled !== "function") return false;
    return this.m.viroSetHDREnabled(enabled);
  }
  setBloomEnabled(enabled: boolean): boolean {
    if (typeof this.m.viroSetBloomEnabled !== "function") return false;
    return this.m.viroSetBloomEnabled(enabled);
  }
  setPBREnabled(enabled: boolean): boolean {
    if (typeof this.m.viroSetPBREnabled !== "function") return false;
    return this.m.viroSetPBREnabled(enabled);
  }
  setShadowsEnabled(enabled: boolean): boolean {
    if (typeof this.m.viroSetShadowsEnabled !== "function") return false;
    return this.m.viroSetShadowsEnabled(enabled);
  }
  // --- Morph targets ---
  //
  // A glTF or FBX model carries its blend shapes in the geometry virocore
  // already loaded; without these nothing on web could name one or move it, so a
  // rig that animates on a phone sat at its rest pose in a browser.
  //
  // Each acts on the node's whole subtree, as the native bridges do: a loaded
  // model keeps its meshes on child nodes.

  /** Weight for one target by name. Unknown names are ignored, as natively. */
  setMorphTargetWeight(node: ViroHandle, target: string, weight: number): boolean {
    if (typeof this.m.viroSetMorphTargetWeight !== "function") return false;
    this.m.viroSetMorphTargetWeight(node, target, weight);
    return true;
  }

  /** The names this model morphs by, sorted, deduplicated across its meshes. */
  getMorphTargetKeys(node: ViroHandle): string[] {
    if (typeof this.m.viroGetMorphTargetKeys !== "function") return [];
    return this.m.viroGetMorphTargetKeys(node) ?? [];
  }

  /**
   * Where the blending runs: "cpu", "gpu" or "hybrid", the same strings native
   * takes. Returns whether every morpher accepted it — the GPU path needs vertex
   * attributes a model may not have left, and virocore refuses rather than
   * degrade silently.
   */
  setMorphMode(node: ViroHandle, mode: "cpu" | "gpu" | "hybrid"): boolean {
    if (typeof this.m.viroSetMorphMode !== "function") return false;
    return this.m.viroSetMorphMode(node, mode);
  }

  /**
   * What the WASM binary is: the virocore commit it was built from, whether that
   * tree was dirty, and when. Empty from a binary built before the stamp existed.
   *
   * The binary is copied by hand out of virocore into this package and from here
   * into an app's node_modules, so by the time a bug report arrives nothing
   * around the file says where it came from. Asking it directly is the only
   * answer that cannot have drifted.
   */
  getBuildId(): string {
    if (typeof this.m.viroGetBuildId !== "function") return "";
    return this.m.viroGetBuildId();
  }

  /**
   * The tone curve alone. This is the switch a caller wants when the curve is
   * the problem: HDR carries PBR with it (virocore's isPBREnabled is
   * `_hdrEnabled && _pbrEnabled`), so switching HDR off to lose Hable also drops
   * every glTF material back to Blinn, where its default specular renders it
   * white. Native's ViroScene has said this as `toneMappingEnabled` all along.
   */
  setToneMappingEnabled(enabled: boolean): boolean {
    if (typeof this.m.viroSetToneMappingEnabled !== "function") return false;
    this.m.viroSetToneMappingEnabled(enabled);
    return true;
  }
  /**
   * Full-screen effects (grayscale, sepia, ...), applied in order; an empty list
   * clears them. They run only while HDR is on, as on native. Returns how many
   * names the engine knows, or -1 on a binary without effects.
   */
  setPostProcessEffects(effects: string[]): number {
    if (typeof this.m.viroSetPostProcessEffects !== "function") return -1;
    return this.m.viroSetPostProcessEffects(effects);
  }

  // --- Physics ---
  //
  // Bullet ships inside the binary and nothing reached it until these existed.
  //
  // `setPhysicsWorld(false, …)` is a real instruction and not a no-op: it
  // detaches every body. virocore creates a physics world on demand and steps
  // whatever it holds, so a scene whose author switched physics off would
  // otherwise simulate at the engine's own gravity.
  setPhysicsWorld(enabled: boolean, gravity: [number, number, number]): boolean {
    if (typeof this.m.viroSetPhysicsWorld !== "function") return false;
    this.m.viroSetPhysicsWorld(enabled, gravity[0], gravity[1], gravity[2]);
    return true;
  }
  /** `tag` is what a collision reports as the other party. */
  setPhysicsBody(
    node: ViroHandle,
    type: ViroPhysicsBodyType,
    mass: number,
    shapeType: ViroPhysicsShapeType,
    shapeParams: number[],
    tag: string,
  ): boolean {
    if (typeof this.m.viroSetPhysicsBody !== "function") return false;
    this.m.viroSetPhysicsBody(node, type, mass, shapeType, shapeParams, tag);
    return true;
  }
  setPhysicsBodyProperties(
    node: ViroHandle,
    restitution: number,
    friction: number,
    useGravity: boolean,
  ): void {
    if (typeof this.m.viroSetPhysicsBodyProperties !== "function") return;
    this.m.viroSetPhysicsBodyProperties(node, restitution, friction, useGravity);
  }
  /**
   * `isConstant: false` is the instant latch the next physics step consumes
   * once. A constant velocity is reasserted on the rigid body every frame and
   * gravity never gets a turn, so a launched object climbs forever — which is
   * why Studio sends its velocity as an instant one.
   */
  setPhysicsVelocity(
    node: ViroHandle,
    velocity: [number, number, number],
    isConstant = false,
  ): void {
    if (typeof this.m.viroSetPhysicsVelocity !== "function") return;
    this.m.viroSetPhysicsVelocity(node, velocity[0], velocity[1], velocity[2], isConstant);
  }
  applyPhysicsImpulse(node: ViroHandle, impulse: [number, number, number]): void {
    if (typeof this.m.viroApplyPhysicsImpulse !== "function") return;
    this.m.viroApplyPhysicsImpulse(node, impulse[0], impulse[1], impulse[2]);
  }
  applyPhysicsTorque(node: ViroHandle, torque: [number, number, number]): void {
    if (typeof this.m.viroApplyPhysicsTorque !== "function") return;
    this.m.viroApplyPhysicsTorque(node, torque[0], torque[1], torque[2]);
  }
  /**
   * Native's `force` and `torque`: applied on every step until replaced. Send
   * them again after setPhysicsBody, which starts a body with none. False when
   * unsupported.
   */
  setPhysicsForces(
    node: ViroHandle,
    forces: ViroPhysicsForce[],
    torque: [number, number, number] = [0, 0, 0],
  ): boolean {
    if (typeof this.m.viroSetPhysicsForces !== "function") return false;
    const flat = forces.flatMap((f) => [...f.value, ...(f.position ?? [0, 0, 0])]);
    this.m.viroSetPhysicsForces(node, flat, torque[0], torque[1], torque[2]);
    return true;
  }
  /**
   * Whether a ray hits a body. Each body hit reports a collision with `tag` as
   * its other tag. null when unsupported.
   */
  findCollisionsWithRay(
    from: [number, number, number],
    to: [number, number, number],
    closest: boolean,
    tag: string,
  ): boolean | null {
    if (typeof this.m.viroFindCollisionsWithRay !== "function") return null;
    return this.m.viroFindCollisionsWithRay(...from, ...to, closest, tag);
  }
  /** As findCollisionsWithRay, sweeping a shape (`setPhysicsBody`'s types and params). */
  findCollisionsWithShape(
    from: [number, number, number],
    to: [number, number, number],
    shapeType: ViroPhysicsShapeType,
    params: number[],
    tag: string,
  ): boolean | null {
    if (typeof this.m.viroFindCollisionsWithShape !== "function") return null;
    return this.m.viroFindCollisionsWithShape(...from, ...to, shapeType, params, tag);
  }
  /** physicsWorld.drawBounds: every body's collider as lines. False when unsupported. */
  setPhysicsDebugDraw(visible: boolean): boolean {
    if (typeof this.m.viroSetPhysicsDebugDraw !== "function") return false;
    this.m.viroSetPhysicsDebugDraw(visible);
    return true;
  }
  clearPhysicsBody(node: ViroHandle): void {
    if (typeof this.m.viroClearPhysicsBody !== "function") return;
    this.m.viroClearPhysicsBody(node);
  }
  /** One callback for the whole scene; pass null to stop listening. */
  setCollisionHandler(handler: ((collision: ViroCollision) => void) | null): boolean {
    if (typeof this.m.viroSetCollisionCallback !== "function") return false;
    this.m.viroSetCollisionCallback((tag, otherTag, px, py, pz, nx, ny, nz) => {
      handler?.({ tag, otherTag, point: [px, py, pz], normal: [nx, ny, nz] });
    });
    return true;
  }

  // --- Textures ---
  createTextureRGBA(
    pixels: Uint8Array | number[],
    width: number,
    height: number,
    sRGB: boolean,
  ): ViroHandle {
    return this.m.viroCreateTextureRGBA(pixels, width, height, sRGB);
  }
  /**
   * Show one half of a stereo image (the left eye's, as a phone does). Set it
   * before the texture goes on a material. The mode is matched ignoring case, as
   * native does. False when the wasm predates it or the mode is not one of them.
   */
  setTextureStereoMode(texture: ViroHandle, mode: ViroStereoMode): boolean {
    if (typeof this.m.viroSetTextureStereoMode !== "function") return false;
    const wanted = String(mode).toLowerCase();
    const index = STEREO_MODES.findIndex((m) => m.toLowerCase() === wanted);
    if (index < 0) return false;
    this.m.viroSetTextureStereoMode(texture, index + 1);
    return true;
  }
  setTextureWrap(texture: ViroHandle, wrapS: ViroWrapMode, wrapT: ViroWrapMode): void {
    this.m.viroSetTextureWrap(texture, wrapS, wrapT);
  }
  setTextureFilter(
    texture: ViroHandle,
    min: ViroFilterMode,
    mag: ViroFilterMode,
    mip: ViroFilterMode,
  ): void {
    this.m.viroSetTextureFilter(texture, min, mag, mip);
  }
  setMaterialTexture(material: ViroHandle, channel: ViroTextureChannel, texture: ViroHandle): void {
    // An older wasm puts a channel it does not know on the diffuse.
    if (channel > ViroTextureChannel.AmbientOcclusion && !this.supportsEmissionAndReflection) return;
    this.m.viroSetMaterialTexture(material, channel, texture);
  }
  destroyTexture(texture: ViroHandle): void {
    this.m.viroDestroyTexture(texture);
  }
  /**
   * Draw at most `fps` frames a second; 0 draws on every display frame. A
   * renderer build that predates it ignores the call.
   */
  setMaxFrameRate(fps: number): void {
    this.m.viroSetMaxFrameRate?.(fps);
  }
  /**
   * A texture the GPU fills straight from a `<video>`, `<canvas>`, ImageBitmap
   * or VideoFrame (see updateTextureFromSource). Returns VIRO_INVALID_HANDLE
   * (0) on a renderer build that predates it; fall back to createTextureRGBA.
   */
  createSourceTexture(sRGB: boolean): ViroHandle {
    if (typeof this.m.viroCreateSourceTexture !== "function") return 0;
    return this.m.viroCreateSourceTexture(sRGB);
  }
  /**
   * Upload the source's current frame into a texture from createSourceTexture.
   * The size follows the source. False when the source has no frame yet.
   */
  updateTextureFromSource(texture: ViroHandle, source: TexImageSource): boolean {
    if (typeof this.m.viroUpdateTextureFromSource !== "function") return false;
    return this.m.viroUpdateTextureFromSource(texture, source);
  }
  /**
   * Fill a texture from createSourceTexture with a camera frame's Y and chroma
   * planes; the GPU converts them to RGB. False when the build predates it (or
   * predates `turns`, for planes that have one), the layout does not fit
   * `data`, or the conversion could not be set up.
   */
  updateTextureFromPlanes(texture: ViroHandle, data: Uint8Array, planes: ViroYuvPlanes): boolean {
    if (typeof this.m.viroUpdateTextureFromYuv !== "function") return false;
    if (planes.turns && typeof this.m.viroSetSourceTextureRotation !== "function") return false;
    this.m.viroSetSourceTextureRotation?.(texture, planes.turns ?? 0);
    const [y, u, v = u] = planes.layout;
    return this.m.viroUpdateTextureFromYuv(
      texture,
      data,
      planes.width,
      planes.height,
      planes.nv12,
      y.offset,
      y.stride,
      u.offset,
      u.stride,
      v.offset,
      v.stride,
      planes.fullRange,
      planes.matrix,
    );
  }

  // --- Background (skybox / 360) ---
  /** Six RGBA8 faces in +X,-X,+Y,-Y,+Z,-Z order, each width*height*4 bytes. */
  createTextureCubeRGBA(
    faces: {
      px: Uint8Array | number[];
      nx: Uint8Array | number[];
      py: Uint8Array | number[];
      ny: Uint8Array | number[];
      pz: Uint8Array | number[];
      nz: Uint8Array | number[];
    },
    width: number,
    height: number,
  ): ViroHandle {
    return this.m.viroCreateTextureCubeRGBA(
      faces.px,
      faces.nx,
      faces.py,
      faces.ny,
      faces.pz,
      faces.nz,
      width,
      height,
    );
  }
  setBackgroundSphere(texture: ViroHandle): void {
    this.m.viroSetBackgroundSphere(texture);
  }
  setBackgroundCube(texture: ViroHandle): void {
    this.m.viroSetBackgroundCube(texture);
  }
  setBackgroundRotation(x: number, y: number, z: number): void {
    this.m.viroSetBackgroundRotation(x, y, z);
  }
  /**
   * The background of the portal `node` is in (or is), as a 360 image, 360
   * video or skybox inside a portal scene sets it natively; the scene's own
   * outside any. False when the wasm only has the scene-wide setters.
   */
  setNodeBackgroundSphere(node: ViroHandle, texture: ViroHandle): boolean {
    if (typeof this.m.viroSetNodeBackgroundSphere !== "function") return false;
    this.m.viroSetNodeBackgroundSphere(node, texture);
    return true;
  }
  setNodeBackgroundCube(node: ViroHandle, texture: ViroHandle): boolean {
    if (typeof this.m.viroSetNodeBackgroundCube !== "function") return false;
    this.m.viroSetNodeBackgroundCube(node, texture);
    return true;
  }
  setNodeBackgroundRotation(node: ViroHandle, x: number, y: number, z: number): boolean {
    if (typeof this.m.viroSetNodeBackgroundRotation !== "function") return false;
    this.m.viroSetNodeBackgroundRotation(node, x, y, z);
    return true;
  }
  /** Clear the background of the portal `node` is in (or is). False when unsupported. */
  removeNodeBackground(node: ViroHandle): boolean {
    if (typeof this.m.viroRemoveNodeBackground !== "function") return false;
    this.m.viroRemoveNodeBackground(node);
    return true;
  }

  // --- Lighting environment (IBL) ---
  /** Load a radiance .hdr already written to the FS at `path` → texture handle. */
  loadRadianceHDRTexture(path: string): ViroHandle {
    return this.m.viroLoadRadianceHDRTexture(path);
  }
  /** Apply an IBL environment texture (0 clears it). */
  setLightingEnvironment(texture: ViroHandle): void {
    this.m.viroSetLightingEnvironment(texture);
  }

  // --- Portals ---
  createPortalScene(): ViroHandle {
    return this.m.viroCreatePortalScene();
  }
  createPortalFrame(): ViroHandle {
    return this.m.viroCreatePortalFrame();
  }
  setPortalEntrance(portalScene: ViroHandle, frame: ViroHandle): void {
    this.m.viroSetPortalEntrance(portalScene, frame);
  }
  setPortalPassable(portalScene: ViroHandle, passable: boolean): void {
    this.m.viroSetPortalPassable(portalScene, passable);
  }
  /**
   * Called with true when the camera walks into the portal scene and false when
   * it walks out; null stops. False when the wasm cannot report crossings.
   */
  setPortalHandler(portalScene: ViroHandle, handler: ((entered: boolean) => void) | null): boolean {
    if (typeof this.m.viroSetPortalEventsEnabled !== "function" || typeof this.m.viroSetPortalCallback !== "function") {
      return false;
    }
    if (!this.portalHandlers) {
      const handlers = new Map<ViroHandle, (entered: boolean) => void>();
      this.portalHandlers = handlers;
      this.m.viroSetPortalCallback((portal, entered) => handlers.get(portal)?.(entered));
    }
    if (handler) this.portalHandlers.set(portalScene, handler);
    else this.portalHandlers.delete(portalScene);
    this.m.viroSetPortalEventsEnabled(portalScene, !!handler);
    return true;
  }

  // --- Particles ---
  createParticleEmitter(
    node: ViroHandle,
    texture: ViroHandle,
    config: {
      particleWidth?: number;
      particleHeight?: number;
      maxParticles?: number;
      emissionRatePerSecond?: [number, number];
      particleLifetime?: [number, number];
      spawnShape?: ViroParticleSpawnShape;
      spawnParams?: [number, number, number];
      velocityMin?: [number, number, number];
      velocityMax?: [number, number, number];
    },
  ): void {
    const [erMin, erMax] = config.emissionRatePerSecond ?? [10, 10];
    const [ltMin, ltMax] = config.particleLifetime ?? [2000, 2000];
    const [sp0, sp1, sp2] = config.spawnParams ?? [0, 0, 0];
    const [vnx, vny, vnz] = config.velocityMin ?? [0, 0, 0];
    const [vxx, vxy, vxz] = config.velocityMax ?? [0, 0, 0];
    this.m.viroCreateParticleEmitter(
      node,
      texture,
      config.particleWidth ?? 0.1,
      config.particleHeight ?? 0.1,
      config.maxParticles ?? 500,
      erMin,
      erMax,
      ltMin,
      ltMax,
      config.spawnShape ?? ViroParticleSpawnShape.Point,
      sp0,
      sp1,
      sp2,
      vnx,
      vny,
      vnz,
      vxx,
      vxy,
      vxz,
    );
  }
  /** Acceleration on a running emitter, as a [min, max] range like velocity. */
  setParticleAcceleration(
    node: ViroHandle,
    min: [number, number, number],
    max: [number, number, number],
  ): void {
    if (typeof this.m.viroSetParticleAcceleration !== "function") return;
    this.m.viroSetParticleAcceleration(node, min[0], min[1], min[2], max[0], max[1], max[2]);
  }
  /**
   * How one of a particle's visual properties behaves over its life: an initial
   * [min, max] range to randomise from, what to interpolate against, and the
   * points to interpolate towards.
   *
   * Without these an emitter draws every particle at full opacity and one size
   * until it expires, so smoke never thins and a spark never shrinks.
   *
   * `intervals` is flattened at VIRO_PARTICLE_INTERVAL_STRIDE floats per point,
   * and virocore drops a trailing partial entry rather than reading past it.
   */
  setParticleModifier(
    node: ViroHandle,
    property: ViroParticleProperty,
    min: [number, number, number],
    max: [number, number, number],
    factor: ViroParticleFactor,
    intervals: number[],
  ): boolean {
    if (typeof this.m.viroSetParticleModifier !== "function") return false;
    this.m.viroSetParticleModifier(
      node,
      property,
      min[0],
      min[1],
      min[2],
      max[0],
      max[1],
      max[2],
      factor,
      intervals,
    );
    return true;
  }
  setParticleEmitterRun(node: ViroHandle, run: boolean): void {
    this.m.viroSetParticleEmitterRun(node, run);
  }
  /** Settings on a live emitter. False when the wasm predates them. */
  configureParticleEmitter(node: ViroHandle, config: ViroParticleEmitterConfig): boolean {
    if (typeof this.m.viroConfigureParticleEmitter !== "function") return false;
    const c: Record<string, unknown> = {};
    const plain = ["delay", "duration", "loop", "fixedToEmitter", "blendMode", "bloomThreshold", "maxParticles", "reset"] as const;
    for (const key of plain) {
      if (config[key] !== undefined) c[key] = config[key];
    }
    for (const key of ["emissionRatePerSecond", "emissionRatePerMeter", "particleLifetime"] as const) {
      const range = config[key];
      if (range) c[key] = [...range];
    }
    if (config.velocity) c.velocity = [...config.velocity.min, ...config.velocity.max];
    if (config.spawnVolume) {
      const v = config.spawnVolume;
      c.spawnVolume = [v.shape, v.onSurface ? 1 : 0, ...v.params];
    }
    if (config.bursts) {
      c.bursts = config.bursts.flatMap((b) => [
        b.factor === "distance" ? 1 : 0,
        b.start,
        b.interval,
        b.min,
        b.max,
        b.cycles,
      ]);
    }
    if (config.explosion !== undefined) {
      const x = config.explosion;
      c.explosion = x ? [...x.position, x.impulse, x.deceleration ?? -1] : [0, 0, 0, -1, -1];
    }
    this.m.viroConfigureParticleEmitter(node, c);
    return true;
  }

  // --- Lights ---
  createLight(type: ViroLightType): ViroHandle {
    return this.m.viroCreateLight(type);
  }
  setLightColor(light: ViroHandle, r: number, g: number, b: number): void {
    this.m.viroSetLightColor(light, r, g, b);
  }
  setLightIntensity(light: ViroHandle, intensity: number): void {
    this.m.viroSetLightIntensity(light, intensity);
  }
  setLightTemperature(light: ViroHandle, temperature: number): void {
    this.m.viroSetLightTemperature(light, temperature);
  }
  setLightDirection(light: ViroHandle, x: number, y: number, z: number): void {
    this.m.viroSetLightDirection(light, x, y, z);
  }
  setLightPosition(light: ViroHandle, x: number, y: number, z: number): void {
    this.m.viroSetLightPosition(light, x, y, z);
  }
  setLightAttenuation(light: ViroHandle, start: number, end: number): void {
    this.m.viroSetLightAttenuation(light, start, end);
  }
  setLightSpotAngles(light: ViroHandle, inner: number, outer: number): void {
    this.m.viroSetLightSpotAngles(light, inner, outer);
  }
  setLightCastsShadow(light: ViroHandle, castsShadow: boolean): void {
    this.m.viroSetLightCastsShadow(light, castsShadow);
  }
  /** Pairs with a node's lightReceivingBitMask: both must intersect to light it. */
  setLightInfluenceBitMask(light: ViroHandle, mask: number): void {
    if (typeof this.m.viroSetLightInfluenceBitMask !== "function") return;
    this.m.viroSetLightInfluenceBitMask(light, mask);
  }
  /**
   * Shadow tuning. `castsShadow` decides whether a light casts at all; these
   * decide whether the result is usable — too small a map or too low a bias is
   * the difference between a shadow and a field of acne.
   *
   * No orthographic position: the native navigators take one but VROLight has no
   * setter for it, so there is nowhere to forward it.
   */
  setLightShadowOpacity(light: ViroHandle, opacity: number): void {
    if (typeof this.m.viroSetLightShadowOpacity !== "function") return;
    this.m.viroSetLightShadowOpacity(light, opacity);
  }
  setLightShadowMapSize(light: ViroHandle, size: number): void {
    if (typeof this.m.viroSetLightShadowMapSize !== "function") return;
    this.m.viroSetLightShadowMapSize(light, size);
  }
  setLightShadowBias(light: ViroHandle, bias: number): void {
    if (typeof this.m.viroSetLightShadowBias !== "function") return;
    this.m.viroSetLightShadowBias(light, bias);
  }
  setLightShadowNearZ(light: ViroHandle, nearZ: number): void {
    if (typeof this.m.viroSetLightShadowNearZ !== "function") return;
    this.m.viroSetLightShadowNearZ(light, nearZ);
  }
  setLightShadowFarZ(light: ViroHandle, farZ: number): void {
    if (typeof this.m.viroSetLightShadowFarZ !== "function") return;
    this.m.viroSetLightShadowFarZ(light, farZ);
  }
  setLightShadowOrthographicSize(light: ViroHandle, size: number): void {
    if (typeof this.m.viroSetLightShadowOrthographicSize !== "function") return;
    this.m.viroSetLightShadowOrthographicSize(light, size);
  }
  addLightToNode(node: ViroHandle, light: ViroHandle): void {
    this.m.viroAddLightToNode(node, light);
  }
  removeLightFromNode(node: ViroHandle, light: ViroHandle): void {
    this.m.viroRemoveLightFromNode(node, light);
  }
  destroyLight(light: ViroHandle): void {
    this.m.viroDestroyLight(light);
  }

  // --- Camera ---
  setNodeCamera(node: ViroHandle): void {
    this.m.viroSetNodeCamera(node);
  }
  setActiveCameraNode(node: ViroHandle): void {
    this.m.viroSetActiveCameraNode(node);
  }
  /**
   * Returns false when the loaded wasm predates orthographic support, so a
   * renderer built before it degrades to perspective instead of throwing on
   * every camera mount. Same reasoning as arSetCameraIntrinsics below.
   */
  setCameraProjection(node: ViroHandle, projection: "perspective" | "orthographic"): boolean {
    if (typeof this.m.viroSetCameraProjection !== "function") {
      return false;
    }
    this.m.viroSetCameraProjection(node, projection === "orthographic" ? 1 : 0);
    return true;
  }
  /** Full vertical height in world units; width follows the viewport aspect ratio. */
  setCameraOrthographicScale(node: ViroHandle, scale: number): boolean {
    if (typeof this.m.viroSetCameraOrthographicScale !== "function") {
      return false;
    }
    this.m.viroSetCameraOrthographicScale(node, scale);
    return true;
  }
  /** Degrees across the viewport's longer side, as ViroCamera's fieldOfView; 0 is the renderer's default. False on an older wasm. */
  setCameraFieldOfView(node: ViroHandle, degrees: number): boolean {
    if (typeof this.m.viroSetCameraFieldOfView !== "function") {
      return false;
    }
    this.m.viroSetCameraFieldOfView(node, degrees);
    return true;
  }

  // --- Model animations ---
  getAnimationKeys(node: ViroHandle): string[] {
    return this.m.viroGetAnimationKeys(node);
  }
  startAnimation(node: ViroHandle, name: string, loop: boolean): void {
    this.m.viroStartAnimation(node, name, loop);
  }
  pauseAnimation(node: ViroHandle): void {
    this.m.viroPauseAnimation(node);
  }
  resumeAnimation(node: ViroHandle): void {
    this.m.viroResumeAnimation(node);
  }
  stopAnimation(node: ViroHandle, jumpToEnd = false): void {
    this.m.viroStopAnimation(node, jumpToEnd);
  }
  /**
   * True when pauseAnimation, resumeAnimation and stopAnimation also reach the
   * node's declarative pass (beginAnimation/commitAnimation), not only a model's
   * own animation. False on a binary built before that.
   */
  get supportsAnimationPause(): boolean {
    return typeof this.m.viroCanPauseDeclarativeAnimations === "function";
  }

  // --- Declarative animations (transform/opacity via transaction) ---
  beginAnimation(
    node: ViroHandle,
    durationSeconds: number,
    delaySeconds: number,
    loop: boolean,
    easing: ViroEasing,
  ): void {
    this.m.viroBeginAnimation(node, durationSeconds, delaySeconds, loop, easing);
  }
  commitAnimation(): void {
    this.m.viroCommitAnimation();
  }

  // --- AR ---
  initAR(): void {
    this.m.viroInitAR();
  }
  arSetPose(
    qx: number,
    qy: number,
    qz: number,
    qw: number,
    px: number,
    py: number,
    pz: number,
    trackingState: ViroTrackingState,
  ): void {
    this.m.viroARSetPose(qx, qy, qz, qw, px, py, pz, trackingState);
  }
  arSetCameraBackground(texture: ViroHandle): void {
    this.m.viroARSetCameraBackground(texture);
  }
  /**
   * The tracker's feature points, Y-up world space, as flat x,y,z, with their
   * ids. Every AR frame carries them until the next call, which is what the
   * point cloud display reads. False against a virocore build without the binding.
   */
  arSetPointCloud(xyz: ArrayLike<number>, ids: ArrayLike<number>): boolean {
    if (typeof this.m.viroARSetPointCloud !== "function") return false;
    this.m.viroARSetPointCloud(Array.from(xyz), Array.from(ids));
    return true;
  }
  /**
   * Draw the point cloud as particles, as ViroARScene's displayPointCloud does on
   * iOS and Android. `texture` null keeps the default dot; `scale` is each
   * particle's world size (native's default is 0.01 x 0.01). False against a
   * virocore build without the binding.
   */
  arDisplayPointCloud(
    display: boolean,
    options: { texture?: ViroHandle | null; scale?: [number, number, number]; maxPoints?: number } = {},
  ): boolean {
    if (typeof this.m.viroARDisplayPointCloud !== "function") return false;
    const [sx, sy, sz] = options.scale ?? [0.01, 0.01, 1];
    this.m.viroARDisplayPointCloud(display, options.texture ?? -1, sx, sy, sz, options.maxPoints ?? 500);
    return true;
  }
  arSetCameraImageSize(width: number, height: number): void {
    this.m.viroARSetCameraImageSize(width, height);
  }
  /**
   * The camera's real intrinsics, which the projection frustum is built from.
   *
   * Prefer this over arSetCameraImageSize wherever the intrinsics are known.
   * With only the dimensions, virocore projects the scene through a fixed
   * 60-degree vertical field of view — the camera background is a screen-space
   * surface and fills the viewport regardless, so the feed looks right while the
   * 3-D content sits in the wrong place, slightly near the optical axis and
   * badly toward the edges.
   *
   * Returns false against a virocore build without the binding, so a caller can
   * tell "no intrinsics were used" from "intrinsics were applied".
   */
  arSetCameraIntrinsics(
    fx: number, fy: number, cx: number, cy: number,
    width: number, height: number,
  ): boolean {
    if (typeof this.m.viroARSetCameraIntrinsics !== "function") {
      this.m.viroARSetCameraImageSize(width, height);
      return false;
    }
    this.m.viroARSetCameraIntrinsics(fx, fy, cx, cy, width, height);
    return true;
  }
}
