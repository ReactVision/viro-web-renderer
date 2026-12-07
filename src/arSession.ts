/**
 * Web AR orchestration for the Viro renderer.
 *
 * The renderer (virocore/WASM) does not track — it just draws the scene from a
 * pose. Tracking runs in a *second* WASM module, tinyvio, driven here in JS: we
 * capture the camera + IMU, feed them to the tracker, read back the 6-DoF pose,
 * convert it from the tracker's Z-up/OpenCV convention into virocore's Y-up/GL
 * convention, and inject it via the AR C API (ViroSceneApi.arSet*).
 *
 * Everything in this file named `Slam*` is named after a C API, not after the
 * engine behind it. tinyvio replaced an earlier tracker and deliberately kept
 * that API — a `SlamModule` factory yielding a `SlamEngine` — so this file, the
 * bridge, and anything written against either keep working untouched. The names
 * are the contract; tinyvio is the implementation.
 *
 * This module is framework-agnostic (pure DOM); ViroARSceneNavigator wires it
 * into React and handles the permission UX.
 */

import { loadBundledSlam, slamLocateFileFor } from "./slamLoader.js";
import type { ViroSceneApi, ViroYuvPlanes } from "./sceneApi.js";
import { ViroTrackingState } from "./sceneApi.js";
import { PoseFilter, type PoseFilterOptions } from "./poseFilter.js";

/**
 * The raw tracking engine (embind class "SlamEngine"; see tinyvio's
 * platforms/slam/slam_web_bindings.cpp). Only the members we drive are typed.
 *
 * poseConfidence and trackingReason are optional because only tinyvio binds
 * them; an engine without them is driven from getStatus alone. setFusedUp is
 * optional for the same reason, and newer than both.
 */
export interface SlamEngine {
  configure(
    fx: number,
    fy: number,
    cx: number,
    cy: number,
    width: number,
    height: number,
    k1: number,
    k2: number,
    p1: number,
    p2: number,
    fastThreshold: number,
    gyroNoise: number,
    accelNoise: number,
    gyroBiasNoise: number,
    accelBiasNoise: number,
    lostThreshold: number,
    lostRecovery: number,
    lostGrace: number,
    qImuCamX: number,
    qImuCamY: number,
    qImuCamZ: number,
    qImuCamW: number,
  ): void;
  start(): void;
  stop(): void;
  feedImu(ts: number, ax: number, ay: number, az: number, gx: number, gy: number, gz: number): void;
  allocFrameBuffer(size: number): number;
  /**
   * Optional pair: a buffer for a full-size luma plane, and the scaling of that
   * plane into the frame buffer. Without them the session scales in JavaScript.
   */
  allocLumaBuffer?(size: number): number;
  scaleLuma?(srcWidth: number, srcHeight: number, srcStride: number, width: number, height: number): boolean;
  processFrame(width: number, height: number, stride: number, timestamp: number): number;
  poseQx(): number;
  poseQy(): number;
  poseQz(): number;
  poseQw(): number;
  posePx(): number;
  posePy(): number;
  posePz(): number;
  trackingQuality(): number;
  getStatus(): number;
  /** 0 none, 1 rotation-only, 2 position without scale, 3 full. See PoseConfidence. */
  poseConfidence?(): number;
  /** Why tracking is degraded; see TrackingReason. 0 when all is well. */
  trackingReason?(): number;
  /** Up in device axes, from the platform's fused attitude (deviceorientation). */
  setFusedUp?(x: number, y: number, z: number): void;
  // Planes (fetch then read by index; all in the tracker's Z-up world space).
  fetchPlanes(maxPlanes: number): number;
  planeId(i: number): number;
  planeCenterX(i: number): number;
  planeCenterY(i: number): number;
  planeCenterZ(i: number): number;
  planeNormalX(i: number): number;
  planeNormalY(i: number): number;
  planeNormalZ(i: number): number;
  planeExtentX(i: number): number;
  planeExtentZ(i: number): number;
  planeType(i: number): number;
  planeConfidence(i: number): number;
  /**
   * Plane i's boundary polygon from the last fetchPlanes, copied to the heap as
   * x,y,z world points (Z-up) at boundaryPtr(). Returns the vertex count.
   * Optional, as everything newer than the original engine is.
   */
  fetchPlaneBoundary?(i: number): number;
  boundaryPtr?(): number;
  /**
   * The map's points with stable ids, in metres (Z-up), copied to the heap:
   * x,y,z floats at pointsPtr(), uint32 ids at pointIdsPtr(). Returns the count;
   * none until the tracker's scale is metric.
   */
  fetchPoints?(maxPoints: number): number;
  pointsPtr?(): number;
  pointIdsPtr?(): number;
  delete(): void;
}

/**
 * The Emscripten module the factory yields.
 *
 * tinyvio's `tinyvio-slam.js` is built with MODULARIZE but deliberately without
 * EXPORT_ES6: it is loaded as a classic <script> that leaves a `SlamModule`
 * global behind, which is what ViroARSceneNavigator.web's `slamScriptUrl` does.
 * There is no ES-module build, so `loadSlam` is where you adapt whatever you
 * have into a factory.
 */
export interface SlamWasmModule {
  SlamEngine: new () => SlamEngine;
  /** Live view of WASM heap; re-read each frame (it detaches on memory growth). */
  HEAPU8: Uint8Array;
  /** Float and uint32 views of the same heap, where the build exports them. */
  HEAPF32?: Float32Array;
  HEAPU32?: Uint32Array;
  [key: string]: unknown;
}

export type SlamWasmFactory = (moduleArg?: Record<string, unknown>) => Promise<SlamWasmModule>;

/** slam_get_status() values (SlamCStatus in slam_c_api.h). */
/** How much of the pose tinyvio vouches for (TinyvioPoseConfidence). */
export enum PoseConfidence {
  None = 0,
  /** Orientation is sound (kept from the gyro); position is held, not measured. */
  RotationOnly = 1,
  PositionNoScale = 2,
  Full = 3,
}

/** Why tracking is degraded (TinyvioTrackingReason). */
export enum TrackingReason {
  None = 0,
  /** No gravity yet: no motion events have arrived, or they are still settling. */
  NoGravity = 1,
  /** Move sideways; turning on the spot never initialises a monocular tracker. */
  InsufficientParallax = 2,
  InsufficientFeatures = 3,
  InsufficientLight = 4,
  ExcessiveMotion = 5,
  PoseSolveFailed = 6,
}

export enum SlamStatus {
  Uninitialized = 0,
  Initializing = 1,
  Running = 2,
  Lost = 3,
}

// VideoFrame formats whose first plane is 8-bit luma.
const LUMA_FORMATS = new Set(["I420", "I420A", "I422", "I422A", "I444", "I444A", "NV12"]);
// A camera frame count older than this is taken as no longer reported (a 30 fps
// camera reports one every 33 ms).
const VIDEO_FRAME_STALE_MS = 250;
// probeTurns compares two pictures as TURN_GRID x TURN_GRID cell means. A turn
// is taken when its correlation reaches TURN_MATCH and leads the opposite
// turn's by TURN_MARGIN.
const TURN_GRID = 16;
const TURN_MATCH = 0.9;
const TURN_MARGIN = 0.2;

interface LumaPlane {
  offset: number;
  stride: number;
  width: number;
  height: number;
}

const MATRIX_INDEX: Record<string, number> = { bt470bg: 0, smpte170m: 0, bt709: 1, "bt2020-ncl": 2 };
const SDR_TRANSFERS = new Set<string>(["bt709", "smpte170m", "iec61966-2-1"]);

function cellMeans(src: Uint8Array, offset: number, stride: number, width: number, height: number): Float32Array {
  const n = TURN_GRID;
  const means = new Float32Array(n * n);
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      let sum = 0;
      for (let b = 0; b < 4; b++) {
        const row = offset + Math.floor(((j + (b + 0.5) / 4) * height) / n) * stride;
        for (let a = 0; a < 4; a++) sum += src[row + Math.floor(((i + (a + 0.5) / 4) * width) / n)];
      }
      means[j * n + i] = sum / 16;
    }
  }
  return means;
}

/** Correlation of `upright` with `planes` turned `turns` quarter turns clockwise. */
function turnedCorrelation(upright: Float32Array, planes: Float32Array, turns: number): number {
  const n = TURN_GRID;
  let sa = 0;
  let sb = 0;
  let saa = 0;
  let sbb = 0;
  let sab = 0;
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const si = turns === 1 ? j : turns === 2 ? n - 1 - i : turns === 3 ? n - 1 - j : i;
      const sj = turns === 1 ? n - 1 - i : turns === 2 ? n - 1 - j : turns === 3 ? i : j;
      const a = upright[j * n + i];
      const b = planes[sj * n + si];
      sa += a;
      sb += b;
      saa += a * a;
      sbb += b * b;
      sab += a * b;
    }
  }
  const count = n * n;
  const va = saa - (sa * sa) / count;
  const vb = sbb - (sb * sb) / count;
  return va > 0 && vb > 0 ? (sab - (sa * sb) / count) / Math.sqrt(va * vb) : 0;
}

/** The frame's planes as updateTextureFromPlanes takes them, or null for a format it does not. */
function yuvPlanes(
  frame: VideoFrame,
  layout: PlaneLayout[],
  width: number,
  height: number,
  turns: number,
): ViroYuvPlanes | null {
  const nv12 = frame.format === "NV12";
  if (!nv12 && frame.format !== "I420" && frame.format !== "I420A") return null;
  if (layout.length < (nv12 ? 2 : 3)) return null;
  const { matrix, fullRange, transfer, primaries } = frame.colorSpace;
  // The conversion keeps the frame's own gamma and gamut, which is right for SDR only.
  if ((transfer && !SDR_TRANSFERS.has(transfer)) || (primaries as string | null) === "bt2020") return null;
  // An untagged frame is taken as browsers take it: BT.601 below 720 lines, BT.709 from there.
  const index = matrix ? MATRIX_INDEX[matrix] : Math.min(width, height) < 720 ? 0 : 1;
  if (index === undefined) return null;
  return {
    width,
    height,
    nv12,
    layout: layout.slice(0, nv12 ? 2 : 3),
    fullRange: fullRange === true,
    matrix: index,
    turns,
  };
}

/** Plane classification (SlamPlaneType in tinyvio's platforms/slam/slam_c_api.h). */
export enum SlamPlaneType {
  HorizontalUpward = 0,
  HorizontalDownward = 1,
  Vertical = 2,
}

/** Viro plane alignment, matching ViroARPlaneAlignment in the bridge. */
export type ArPlaneAlignment =
  | "Horizontal"
  | "HorizontalUpward"
  | "HorizontalDownward"
  | "Vertical";

/**
 * A detected plane, converted from the tracker (Z-up) to virocore (Y-up) world space.
 * `rotation` (Euler degrees) orients local +Y to the plane normal, so children
 * placed in the local XZ plane lie on the surface. width/height are the extents
 * along the plane's local X/Z.
 *
 * That rectangle is the bounds of what tinyvio actually found, a boundary
 * polygon, which comes with it in `polygon` wherever the engine exposes it. The
 * box is never smaller than the surface and on a room-sized floor it can be
 * noticeably larger — fine for placing an object on, misleading if you draw it;
 * draw the polygon.
 */
export interface ArPlaneAnchor {
  id: string;
  center: [number, number, number];
  normal: [number, number, number];
  rotation: [number, number, number];
  width: number;
  height: number;
  alignment: ArPlaneAlignment;
  confidence: number;
  /**
   * The plane's boundary, as [x, z] in its local frame around `center`, in metres.
   * The live tracker supplies it (tinyvio with fetchPlaneBoundary), and so do a
   * recording and a virtual feed.
   */
  polygon?: [number, number][];
}

/**
 * A ray hit, in virocore (Y-up) world space: on a detected plane, or on one of
 * the tracker's feature points (`anchorId` empty, `normal` toward the camera).
 */
export interface ArHitResult {
  anchorId: string;
  position: [number, number, number];
  normal: [number, number, number];
  distance: number;
  /** What was hit. Absent on results from older builds, which only hit planes. */
  kind?: "plane" | "featurePoint";
}

/**
 * The tracker's feature points, in virocore (Y-up) world space, metres, with an
 * id per point that stays the same while the point lives — ARKit's
 * rawFeaturePoints. Empty until the tracker's scale is metric.
 */
export interface ArPointCloud {
  points: [number, number, number][];
  identifiers: number[];
}

/**
 * Pinhole intrinsics; if omitted they are derived from the capture resolution.
 *
 * `k1`/`k2`/`p1`/`p2` are part of the C API and are accepted, but tinyvio has
 * no distortion model and ignores them. Fine for a phone's normal rear camera,
 * wrong for an ultrawide — and said here rather than left to be discovered.
 */
export interface SlamIntrinsics {
  fx: number;
  fy: number;
  cx: number;
  cy: number;
  /** Accepted and unused: tinyvio has no distortion model. */
  k1?: number;
  /** Accepted and unused: tinyvio has no distortion model. */
  k2?: number;
  /** Accepted and unused: tinyvio has no distortion model. */
  p1?: number;
  /** Accepted and unused: tinyvio has no distortion model. */
  p2?: number;
}

/**
 * Tracker tuning knobs, as the C API defines them.
 *
 * Five of the eight reach nothing. tinyvio is keyframe-and-bundle-adjustment,
 * not a filter, so the IMU noise densities have no counterpart and its
 * `slam_configure` accepts and ignores them; `lostRecovery` it does not read at
 * all. They stay in the type because the C API has the fields and a caller with
 * an older engine may still be setting them, but changing them here does
 * nothing, and a knob that silently does nothing is worse than one that is not
 * offered — hence the per-field notes.
 *
 * `fastThreshold`, `lostThreshold` and `lostGrace` do take effect.
 */
export interface SlamTuning {
  /** FAST corner threshold. Lower finds more corners, and noisier ones. */
  fastThreshold: number;
  /** Ignored by tinyvio: no filter, so no noise density. */
  gyroNoise: number;
  /** Ignored by tinyvio: no filter, so no noise density. */
  accelNoise: number;
  /** Ignored by tinyvio: no filter, so no bias random walk. */
  gyroBiasNoise: number;
  /** Ignored by tinyvio: no filter, so no bias random walk. */
  accelBiasNoise: number;
  /** Minimum tracked features to hold a pose. */
  lostThreshold: number;
  /** Ignored by tinyvio: recovery is not gated on a feature count. */
  lostRecovery: number;
  /** Consecutive failed frames tolerated before tracking is declared lost. */
  lostGrace: number;
}

const DEFAULT_TUNING: SlamTuning = {
  fastThreshold: 15,
  gyroNoise: 5e-3,
  accelNoise: 5e-2,
  gyroBiasNoise: 5e-4,
  accelBiasNoise: 1e-2,
  lostThreshold: 8,
  lostRecovery: 15,
  lostGrace: 5,
};

export interface ViroArSessionOptions {
  /** The renderer scene API to inject poses into. */
  sceneApi: ViroSceneApi;
  /**
   * Override how the tracking engine's module factory is obtained.
   *
   * Optional. By default the engine bundled with this package is used — tinyvio,
   * under `slam/` — so web AR needs nothing but an `npm install`. Supply this
   * only to load the engine some other way: a different build, a version you
   * host yourself, or a host with no DOM to inject a script into.
   *
   *   loadSlam: () => globalThis.SlamModule   // an engine you loaded already
   */
  loadSlam?: () =>
    | Promise<SlamWasmFactory | { default: SlamWasmFactory }>
    | SlamWasmFactory
    | { default: SlamWasmFactory };
  /**
   * Directory URL where `tinyvio-slam.js` and `tinyvio-slam.wasm` are served,
   * when they are not the copy inside this package. Set this if your bundler
   * rewrites `import.meta.url`, or if you serve the engine from `public/` or a
   * CDN. Also settable globally via `globalThis.VIRO_SLAM_ASSET_BASE`.
   */
  slamBaseUrl?: string;
  /**
   * The frame size the tracker solves on, in pixels along the long axis first.
   * Default 640x480. The tracker processes every pixel on the main thread each
   * frame, so this is a cost, not a quality setting: the camera feed on screen
   * comes from the stream (`feedWidth`/`feedHeight`), not from this. The height
   * follows the stream's aspect, so a 16:9 stream tracks at 640x360.
   */
  captureWidth?: number;
  captureHeight?: number;
  /**
   * The camera stream requested for display. Default 1280x960. On a renderer
   * with source textures the feed is drawn from the stream at this size,
   * straight from the <video>; the tracker gets its own downscaled copy. On an
   * older renderer the feed falls back to the tracker's frame.
   */
  feedWidth?: number;
  feedHeight?: number;
  /** Camera facing; default "environment" (rear camera). */
  facingMode?: "environment" | "user";
  /**
   * Measured camera intrinsics, instead of the resolution-derived guess.
   *
   * Supply these when you have them: the frustum, the tracking and the hit test
   * are all built on this one camera, and the fallback is an assumption whose
   * best-fitting value varied by a factor of 1.6 across three recordings from a
   * single phone.
   */
  intrinsics?: SlamIntrinsics;
  /**
   * The resolution `intrinsics` were measured at, when it is not the size the
   * camera actually delivers.
   *
   * Focal length in pixels scales with the image, and a calibration is normally
   * done at the sensor's full resolution while `getUserMedia` hands over
   * something far smaller — 1920x1440 measured against a 640x480 capture is a
   * focal three times too long. Left unstated, the intrinsics are taken to
   * describe the delivered frame as-is, which is right only when the two match.
   */
  intrinsicsSize?: { width: number; height: number };
  /** Override SLAM tuning. */
  tuning?: Partial<SlamTuning>;
  /** Draw the live camera feed behind the scene. Default true. */
  showCameraBackground?: boolean;
  /**
   * Draw at most this many frames a second while the session runs. The camera
   * and the pose change at the camera's rate (30 on most phones), so a higher
   * rate only smooths the scene's own animation, and costs GPU time and heat.
   * Default: no cap.
   */
  maxFrameRate?: number;
  /** Detect planes and surface them via onAnchorsUpdated. Default false. */
  detectPlanes?: boolean;
  /**
   * Render the scene even while tracking is Limited/Unavailable (forces Normal
   * into the renderer). For desktop dev/preview where there's no IMU, so the
   * tracker never converges. Real tracking state is still reported via onStatus.
   */
  renderWhileLimited?: boolean;
  /**
   * Hide the scene's content while tracking is lost, instead of drawing it
   * from the last pose. Default true. A held pose freezes the camera, so the
   * content stays put on screen while the feed moves behind it; hiding it
   * after a short grace reads as "lost" rather than as content stuck to the
   * display. The camera feed keeps drawing either way.
   */
  hideContentWhenLost?: boolean;
  /** Max planes to fetch per update when detectPlanes is on. Default 10. */
  maxPlanes?: number;
  /**
   * Smooth the pose before it reaches the renderer (One Euro filter), or
   * `false` to pass the raw solve through. On by default: tinyvio does not
   * filter, and the raw pose shakes content visibly even while tracking is
   * healthy.
   */
  poseSmoothing?: PoseFilterOptions | false;
  /**
   * Reported each frame with the tracking state and quality [0,1], and the
   * engine's graded detail when it has one.
   *
   * The state is debounced: it drops out of Normal only after tracking has
   * stayed degraded for a moment, and comes back at once, so a UI bound to it
   * does not flash through every short dropout. `confidence` and `reason` are
   * the frame's own, undebounced. A `Normal` can still be a pose that is
   * six-degree-of-freedom but not yet metric (`PositionNoScale`): content
   * placed by `hitTest` is right, content placed at "1.5 metres" is not.
   * `reason === NoGravity` for more than a moment means no motion events are
   * arriving, and without them the tracker never starts.
   */
  onStatus?: (
    state: ViroTrackingState,
    quality: number,
    detail?: { confidence: PoseConfidence; reason: TrackingReason },
  ) => void;
  /** Called when the set of detected planes changes (added/removed/moved). */
  onAnchorsUpdated?: (anchors: ArPlaneAnchor[]) => void;
  /**
   * Read the tracker's feature points every frame: they go to the renderer (for
   * setPointCloudDisplay), to hit tests as feature-point results, and to
   * onPointCloudUpdated. Default false; setPointCloudEnabled changes it later.
   */
  pointCloud?: boolean;
  /** Most points read per frame. Default 1000. */
  maxPoints?: number;
  /** Called each frame the point cloud is read, with that frame's points. */
  onPointCloudUpdated?: (cloud: ArPointCloud) => void;
  /** Called once if starting fails (permissions, no camera, engine load error). */
  onError?: (error: Error) => void;
  /**
   * Replay a recorded session instead of tracking a live one.
   *
   * When set, the camera and the tracking engine are both bypassed: frames come
   * from the supplied video and poses from the supplied array, stepped one at a
   * time by the caller rather than by requestAnimationFrame. Everything
   * downstream is unchanged -- the same arSetPose and the same camera-background
   * upload the live path uses -- so a scene composited this way is composited
   * exactly as it would be on a device.
   *
   * The poses are computed offline (tinyvio's replay tool over the recording's
   * video and IMU) rather than re-tracked here. That keeps this deterministic
   * and quick, and keeps two questions apart: whether tracking held is answered
   * by the analysis that produced these poses, and this only answers what the
   * scene looks like on top of it.
   */
  playback?: ArPlaybackSource;
}

/** One replayed frame: when it was taken, and where the camera was. */
export interface ArPlaybackFrame {
  /** Seconds from the start of the recording. */
  t: number;
  /** Camera orientation, virocore (Y-up/GL) space, [x, y, z, w]. */
  q: readonly [number, number, number, number];
  /** Camera position, virocore (Y-up/GL) space. */
  p: readonly [number, number, number];
  /** False on frames the tracker did not hold; the scene is hidden on those. */
  tracked?: boolean;
}

export interface ArPlaybackSource {
  /** The recording, as anything an HTMLVideoElement can play. */
  videoUrl: string;
  /** One entry per frame, in order. */
  frames: ArPlaybackFrame[];
  /** Optional plane anchors per frame, already in virocore space. */
  planes?: ArPlaneAnchor[][];
  /**
   * The recording camera's intrinsics. Supply them: the poses were solved with
   * this camera, and rendering them through a different one puts the content in
   * the wrong place — see ViroArSession.applyIntrinsics.
   */
  intrinsics?: SlamIntrinsics;
  /**
   * The resolution `intrinsics` were measured at, when it is not the video's
   * own. Focal length in pixels scales with the image, so intrinsics from a
   * 1920-wide capture describe a 640-wide decode only after scaling.
   */
  intrinsicsSize?: { width: number; height: number };
  /**
   * The video's display rotation in degrees, from its container metadata.
   *
   * Needed because `intrinsics` describe the sensor-native frame while the
   * `<video>` element presents the rotated one: a phone recording is commonly a
   * 3840x2160 stream tagged -90 that every player shows as 2160x3840. Left
   * unstated, the scale factors in startPlayback get computed across the two
   * orientations -- a portrait canvas divided by a landscape intrinsics size --
   * so fx and fy come out wrong by different amounts and in opposite
   * directions. The camera then has the wrong field of view and content does
   * not hold still against the footage, which reads as a tracking fault.
   */
  intrinsicsRotation?: number;
}

// --- Axis conversion (tracker Z-up/OpenCV → virocore Y-up/GL), ported from the
// tracker's own demo host (tinyvio web/index.html). Quaternions are [x, y, z, w].
//   frameChange = Rx(-90°): world Z-up → world Y-up
//   cameraFlip  = Rx(180°): OpenCV camera (Y-down, Z-fwd) → GL camera (Y-up, Z-back)
//   position'    = frameChange · position
//   orientation' = frameChange · slamQuat · cameraFlip
const FRAME_Q: readonly [number, number, number, number] = [-Math.SQRT1_2, 0, 0, Math.SQRT1_2];
const CAM_FLIP: readonly [number, number, number, number] = [1, 0, 0, 0];

type Quat = readonly [number, number, number, number];

function quatMul(a: Quat, b: Quat): [number, number, number, number] {
  const [ax, ay, az, aw] = a;
  const [bx, by, bz, bw] = b;
  return [
    aw * bx + ax * bw + ay * bz - az * by,
    aw * by - ax * bz + ay * bw + az * bx,
    aw * bz + ax * by - ay * bx + az * bw,
    aw * bw - ax * bx - ay * by - az * bz,
  ];
}

function quatRotateVec(q: Quat, v: readonly [number, number, number]): [number, number, number] {
  const [qx, qy, qz, qw] = q;
  const [vx, vy, vz] = v;
  // t = 2 * cross(q.xyz, v); v' = v + qw*t + cross(q.xyz, t)
  const tx = 2 * (qy * vz - qz * vy);
  const ty = 2 * (qz * vx - qx * vz);
  const tz = 2 * (qx * vy - qy * vx);
  return [
    vx + qw * tx + (qy * tz - qz * ty),
    vy + qw * ty + (qz * tx - qx * tz),
    vz + qw * tz + (qx * ty - qy * tx),
  ];
}

type Vec3 = [number, number, number];

function cross(a: readonly [number, number, number], b: readonly [number, number, number]): Vec3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
function dot(a: readonly [number, number, number], b: readonly [number, number, number]): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}
function normalize(v: readonly [number, number, number]): Vec3 {
  const len = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / len, v[1] / len, v[2] / len];
}

/** Quaternion [x,y,z,w] rotating unit vector `a` onto unit vector `b`. */
function quatFromUnitVectors(a: Vec3, b: Vec3): [number, number, number, number] {
  const d = dot(a, b);
  if (d > 0.999999) return [0, 0, 0, 1];
  if (d < -0.999999) {
    // Antiparallel: rotate 180° about any axis perpendicular to a.
    let axis = cross([1, 0, 0], a);
    if (Math.hypot(axis[0], axis[1], axis[2]) < 1e-6) axis = cross([0, 0, 1], a);
    const [x, y, z] = normalize(axis);
    return [x, y, z, 0];
  }
  const c = cross(a, b);
  const q: [number, number, number, number] = [c[0], c[1], c[2], 1 + d];
  const len = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
  return [q[0] / len, q[1] / len, q[2] / len, q[3] / len];
}

/** Quaternion [x,y,z,w] → Euler degrees (XYZ order, matching VRONode). */
function quatToEulerDeg(q: readonly [number, number, number, number]): Vec3 {
  const [x, y, z, w] = q;
  const rad = 180 / Math.PI;
  // XYZ intrinsic.
  const sinrCosp = 2 * (w * x + y * z);
  const cosrCosp = 1 - 2 * (x * x + y * y);
  const roll = Math.atan2(sinrCosp, cosrCosp);
  const sinp = 2 * (w * y - z * x);
  const pitch = Math.abs(sinp) >= 1 ? (Math.sign(sinp) * Math.PI) / 2 : Math.asin(sinp);
  const sinyCosp = 2 * (w * z + x * y);
  const cosyCosp = 1 - 2 * (y * y + z * z);
  const yaw = Math.atan2(sinyCosp, cosyCosp);
  return [roll * rad, pitch * rad, yaw * rad];
}

function slamPlaneAlignment(type: number): ArPlaneAlignment {
  switch (type) {
    case SlamPlaneType.HorizontalDownward:
      return "HorizontalDownward";
    case SlamPlaneType.Vertical:
      return "Vertical";
    default:
      return "HorizontalUpward";
  }
}

/**
 * The state the renderer draws with, which is not the one a UI shows.
 *
 * virocore applies the full pose on Normal, keeps the rotation and holds the
 * position on Limited, and holds both on Unavailable. tinyvio grades its pose, so
 * a relocalising frame whose rotation is still sound goes through as Limited
 * instead of being thrown away. An engine that cannot grade is trusted only when
 * it says Running; everything else holds.
 */
function rendererTrackingState(
  state: ViroTrackingState,
  confidence: PoseConfidence | undefined,
): ViroTrackingState {
  if (confidence === undefined) {
    return state === ViroTrackingState.Normal ? ViroTrackingState.Normal : ViroTrackingState.Unavailable;
  }
  if (confidence >= PoseConfidence.PositionNoScale) return ViroTrackingState.Normal;
  if (confidence === PoseConfidence.RotationOnly) return ViroTrackingState.Limited;
  return ViroTrackingState.Unavailable;
}

/** Consecutive degraded frames before the reported state leaves Normal. */
const STATUS_DEBOUNCE_FRAMES = 15;

/** Reasons that make a tracked frame Limited rather than Normal (ARKit's rule). */
const DEGRADING_REASONS: ReadonlySet<TrackingReason> = new Set([
  TrackingReason.ExcessiveMotion,
  TrackingReason.InsufficientFeatures,
  TrackingReason.InsufficientLight,
]);

/** A feature point counts as hit when it is within this angle of the ray (ARKit-like). */
const FEATURE_POINT_HIT_RAD = 0.02;

/**
 * Consecutive held (Unavailable) frames before anchored content is hidden.
 *
 * A held frame freezes the camera, so everything in the scene stays where it
 * was on screen while the feed behind it moves: content reads as glued to the
 * display. tinyvio's reference host hides after the same quarter of a second,
 * measured: a three-frame dropout already moves an anchor 40 px on a 480-wide
 * image, so there is no length at which a frozen pose stays believable.
 */
const LOST_HIDE_FRAMES = 15;

/** The screen angle the browser reports (0, 90, 180, -90/270). */
function screenAngleDeg(): number {
  if (typeof window === "undefined") return 0;
  const angle = window.screen?.orientation?.angle;
  if (typeof angle === "number") return angle;
  const legacy = (window as { orientation?: unknown }).orientation;
  return typeof legacy === "number" ? legacy : 0;
}

/**
 * tinyvio's cameraFromDeviceForOrientation() as a quaternion [x,y,z,w], the
 * form `configure` takes it in: Rz(-angle) * Rx(180deg), where Rx(180deg) is
 * the portrait baseline for a rear camera (camera Y down = device -Y, camera Z
 * forward = device -Z) and Rz spins the image axes within the screen plane.
 *
 * Passing identity here instead tells the tracker the camera looks out of the
 * screen with its Y up: the gyro prediction then pushes features the wrong way
 * and gravity lands on the wrong axis, which on a phone shows up as tracking
 * that never holds and a world tilted under the content.
 *
 * No half-turn offset. tinyvio's web/host.js adds 180 degrees to the angle, but
 * that host also feeds the tracker an attitude from deviceorientation, which
 * this engine does not take. Here the offset maps the gyro's X and Y onto the
 * camera's -X and -Y, so pitch and yaw come out inverted (seen on an iPhone in
 * portrait); without it all three axes land where the physics puts them.
 */
export function cameraFromDeviceQuat(screenAngle: number): [number, number, number, number] {
  const a = (-screenAngle * Math.PI) / 180;
  // (cos(a/2) + sin(a/2) k) * i = cos(a/2) i + sin(a/2) j
  return [Math.cos(a / 2), Math.sin(a / 2), 0, 0];
}

/**
 * DeviceMotion's rotationRate as angular velocity about the device's X, Y and Z
 * axes, in the event's own units (degrees per second).
 *
 * The spec names the components after the Euler angles -- beta about X, gamma
 * about Y, alpha about Z -- and Chrome on Android follows it. WebKit, and so
 * every browser on iOS, fills alpha, beta and gamma with the sensor's X, Y and
 * Z rates in that order. Measured on an iPhone (iOS 18.7, Safari 27) by fitting
 * rotationRate against the body rate derived from deviceorientation over every
 * signed permutation: WebKit's order left 0.16 relative error, the spec's 1.40.
 * Read the spec's way on iOS, pitch and yaw arrive on each other's axes, which
 * only shows when the phone turns in place: with parallax the image outvotes
 * the gyro, without it the content swings in directions no rotation explains.
 */
export function deviceGyro(
  r: { alpha: number | null; beta: number | null; gamma: number | null },
  webkit: boolean,
): [number, number, number] {
  const alpha = r.alpha ?? 0;
  const beta = r.beta ?? 0;
  const gamma = r.gamma ?? 0;
  return webkit ? [alpha, beta, gamma] : [beta, gamma, alpha];
}

/**
 * iOS reports accelerationIncludingGravity with the opposite sign to the spec
 * that Chrome on Android follows; fed as-is, "up" comes out as down. Same
 * platform test as tinyvio's web/host.js, iPadOS-as-Mac included.
 */
function isApplePlatform(): boolean {
  if (typeof navigator === "undefined") return false;
  return /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

function slamStatusToTrackingState(status: number): ViroTrackingState {
  switch (status) {
    case SlamStatus.Running:
      return ViroTrackingState.Normal;
    case SlamStatus.Initializing:
      return ViroTrackingState.Limited;
    default:
      return ViroTrackingState.Unavailable;
  }
}

/**
 * Runs the camera + IMU capture loop and injects poses into the renderer.
 * Create one, call start(), and stop() when done.
 */
/**
 * Quarter turns, clockwise, that a player applies to reach the displayed image.
 *
 * ffmpeg reports `rotation=-90` for the common portrait phone capture, and the
 * displayed frame is the sensor frame turned 90 degrees *clockwise* — verified
 * by decoding one frame both ways and correlating. The sign is the opposite of
 * what the metadata reads like, which is worth stating because guessing it
 * wrong is silent: the content still renders, just never where the footage is.
 */
/** Hamilton product, a then b, both (x, y, z, w). */
function quatMulLocal(
  a: readonly number[], b: readonly [number, number, number, number],
): [number, number, number, number] {
  const [ax, ay, az, aw] = a as [number, number, number, number];
  const [bx, by, bz, bw] = b;
  return [
    aw * bx + ax * bw + ay * bz - az * by,
    aw * by - ax * bz + ay * bw + az * bx,
    aw * bz + ax * by - ay * bx + az * bw,
    aw * bw - ax * bx - ay * by - az * bz,
  ];
}

function quarterTurnsCW(rotationDeg: number): number {
  return (((Math.round(-rotationDeg / 90) % 4) + 4) % 4);
}

/**
 * Intrinsics as they apply to the displayed image.
 *
 * A quarter turn swaps the focal axes and moves the principal point. This is
 * only half the correction: turning the image also means the displayed x axis
 * no longer runs along the camera's x, so the camera has to be rolled to match
 * (see rollForDisplay). Intrinsics alone cannot express an axis swap, and
 * applying them without the roll leaves content that renders but does not sit
 * on the footage.
 */
function rotateIntrinsics(
  i: SlamIntrinsics,
  size: { width: number; height: number },
  rotationDeg: number,
): { intrinsics: SlamIntrinsics; size: { width: number; height: number } } {
  const q = quarterTurnsCW(rotationDeg);
  const { width: W, height: H } = size;
  if (q === 0) return { intrinsics: i, size };
  if (q === 2) return { intrinsics: { ...i, cx: W - 1 - i.cx, cy: H - 1 - i.cy }, size };
  const swapped = { fx: i.fy, fy: i.fx };
  return q === 1
    // clockwise: (x, y) -> (H-1-y, x)
    ? { intrinsics: { ...swapped, cx: H - 1 - i.cy, cy: i.cx }, size: { width: H, height: W } }
    // anticlockwise: (x, y) -> (y, W-1-x)
    : { intrinsics: { ...swapped, cx: i.cy, cy: W - 1 - i.cx }, size: { width: H, height: W } };
}

/**
 * The camera roll that goes with that image rotation, as a quaternion to apply
 * on the right of the pose (camera-local).
 *
 * Solved against ground truth rather than reasoned: projecting the tracker's
 * own anchor through every combination of roll and axis swap, only 90 degrees
 * with the swap reproduces the pixel the tracker reports, and it does so to
 * 0.004 px median over 205 frames. Every other combination is off by hundreds.
 */
function rollForDisplay(rotationDeg: number): [number, number, number, number] {
  const a = (quarterTurnsCW(rotationDeg) * Math.PI) / 2;
  return [0, 0, Math.sin(a / 2), Math.cos(a / 2)];
}

export class ViroArSession {
  private readonly opts: ViroArSessionOptions;
  private readonly tuning: SlamTuning;

  private engine: SlamEngine | null = null;
  private module: SlamWasmModule | null = null;
  private stream: MediaStream | null = null;
  private video: HTMLVideoElement | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;

  private rafId = 0;
  private running = false;
  private imuHandler: ((e: DeviceMotionEvent) => void) | null = null;
  private orientationHandler: ((e: DeviceOrientationEvent) => void) | null = null;

  private bgTexture = 0; // current camera-feed texture handle (0 = none)
  // True when bgTexture is a source texture the GPU fills from the <video>;
  // false when it is re-created from the tracker's RGBA bytes each frame.
  private bgFromSource = false;
  // Whether camera frames are read as VideoFrame luma; null until the first
  // frame decides. A frame being read keeps the next one from starting.
  private lumaFrames: boolean | null = null;
  // Quarter turns clockwise that make a frame's planes upright.
  private lumaTurns = 0;
  private turnsProbe = false;
  private turnCopy: Uint8Array | null = null;
  private frameBusy = false;
  private lumaCopy: Uint8Array | null = null;
  // The planes of the frame in lumaCopy, when the background can be filled from them.
  private lumaPlanes: ViroYuvPlanes | null = null;
  private lastFrameTime = -1;
  // The camera's frame count from requestVideoFrameCallback, when it was last
  // reported, and the count the canvas path last tracked. -1 until the first report.
  private presentedFrames = -1;
  private presentedAt = 0;
  private trackedPresented = -1;
  private planeUploads = true;
  private poseFilter: PoseFilter | null = null;
  // Debounced state handed to onStatus; see STATUS_DEBOUNCE_FRAMES.
  private reportedState: ViroTrackingState = ViroTrackingState.Unavailable;
  private degradedFrames = 0;
  // Consecutive held frames, and whether that hid the content; see LOST_HIDE_FRAMES.
  private lostFrames = 0;
  private contentHidden = false;
  private playbackIndex = -1;
  // The camera handed to the renderer, kept so hitTest can unproject through
  // the same frustum the renderer projects with. Null until start().
  private appliedIntrinsics: { intr: SlamIntrinsics; width: number; height: number } | null = null;

  // Latest camera pose in virocore (Y-up) world space, for hit-testing.
  private lastCamPos: Vec3 = [0, 0, 0];
  private lastCamQuat: [number, number, number, number] = [0, 0, 0, 1];
  // Last emitted plane set (by id) for change detection.
  private planeSnapshot = new Map<string, ArPlaneAnchor>();
  private lastPlanes: ArPlaneAnchor[] = [];
  private pointCloudOn = false;
  private lastPoints: Float32Array = new Float32Array(0);
  private lastPointIds: Uint32Array = new Uint32Array(0);

  constructor(options: ViroArSessionOptions) {
    this.opts = options;
    this.tuning = { ...DEFAULT_TUNING, ...(options.tuning ?? {}) };
    this.pointCloudOn = !!options.pointCloud;
  }

  /**
   * Requests camera/IMU access, boots the tracker, and starts injecting poses.
   * DeviceMotion permission (iOS Safari) must already be granted by the caller
   * from a user gesture; see ViroARSceneNavigator.
   *
   * Rejects if it cannot start, after calling `onError`. Both happen: `onError`
   * is where a UI shows the reason, and the rejection is what stops an `await
   * session.start()` from continuing as though a session existed. This used to
   * resolve either way on the live path — a denied camera then looked, to
   * everything downstream, exactly like a granted one.
   */
  async start(): Promise<void> {
    if (this.opts.playback) {
      await this.startPlayback(this.opts.playback);
      return;
    }
    try {
      const factory = await this.resolveSlamFactory();
      // Pin the .wasm to the same directory as the bundled glue. Emscripten
      // otherwise resolves it against the host page, which 404s the moment the
      // engine is served from anywhere but the site root. An engine the caller
      // loaded itself finds its .wasm next to its own script.
      const locateFile = slamLocateFileFor(Boolean(this.opts.loadSlam), this.opts.slamBaseUrl);
      const module = await factory(locateFile ? { locateFile } : {});
      this.module = module;
      this.engine = new module.SlamEngine();

      const feedWidth = this.opts.feedWidth ?? 1280;
      const feedHeight = this.opts.feedHeight ?? 960;

      // One stream, two consumers. The display used to share the tracker's
      // 640x480 buffer, so what a viewer saw was set by what the tracker could
      // afford at 60 Hz. Now the stream is asked for at display size and the
      // tracker is handed a downscaled copy.
      this.stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: this.opts.facingMode ?? "environment",
          width: feedWidth,
          height: feedHeight,
        },
        audio: false,
      });

      const video = document.createElement("video");
      video.playsInline = true;
      video.muted = true;
      video.srcObject = this.stream;
      // Safari (and some mobile browsers) won't decode/paint a detached <video>,
      // so drawImage() would yield black frames. Attach it hidden to the DOM.
      video.setAttribute("aria-hidden", "true");
      Object.assign(video.style, {
        position: "fixed",
        top: "0",
        left: "0",
        width: "1px",
        height: "1px",
        opacity: "0",
        pointerEvents: "none",
        zIndex: "-1",
      } as Partial<CSSStyleDeclaration>);
      document.body.appendChild(video);
      await video.play();
      this.video = video;
      this.watchVideoFrames(video);

      const track = this.stream.getVideoTracks()[0];
      const settings = track?.getSettings() ?? {};
      const streamW = video.videoWidth || settings.width || feedWidth;
      const streamH = video.videoHeight || settings.height || feedHeight;

      // The tracker's frame: the stream's aspect and orientation, no longer
      // along its long axis than captureWidth/captureHeight allow.
      const trackLong = Math.max(this.opts.captureWidth ?? 640, this.opts.captureHeight ?? 480);
      const scale = Math.min(1, trackLong / Math.max(streamW, streamH));
      const capW = Math.max(1, Math.round(streamW * scale));
      const capH = Math.max(1, Math.round(streamH * scale));

      const intr = this.resolveIntrinsics(capW, capH, { width: streamW, height: streamH });
      // Fixed at start: rotating the device mid-session also swaps the stream's
      // dimensions, which the capture canvas does not follow either.
      const [cdx, cdy, cdz, cdw] = cameraFromDeviceQuat(screenAngleDeg());
      this.engine.configure(
        intr.fx,
        intr.fy,
        intr.cx,
        intr.cy,
        capW,
        capH,
        intr.k1 ?? 0,
        intr.k2 ?? 0,
        intr.p1 ?? 0,
        intr.p2 ?? 0,
        this.tuning.fastThreshold,
        this.tuning.gyroNoise,
        this.tuning.accelNoise,
        this.tuning.gyroBiasNoise,
        this.tuning.accelBiasNoise,
        this.tuning.lostThreshold,
        this.tuning.lostRecovery,
        this.tuning.lostGrace,
        // Camera-from-device rotation (x,y,z,w); see cameraFromDeviceQuat.
        cdx,
        cdy,
        cdz,
        cdw,
      );
      this.engine.start();

      this.canvas = document.createElement("canvas");
      this.canvas.width = capW;
      this.canvas.height = capH;
      this.ctx = this.canvas.getContext("2d", { willReadFrequently: true });

      this.opts.sceneApi.initAR();
      if (this.opts.maxFrameRate) this.opts.sceneApi.setMaxFrameRate(this.opts.maxFrameRate);
      // The same intrinsics the tracker is solving with, so the renderer's
      // frustum is the camera the poses were computed in. The feed shares the
      // tracker frame's aspect, so the same frustum lines up with it too.
      this.applyIntrinsics(intr, capW, capH);

      if (this.opts.showCameraBackground !== false) {
        const tex = this.opts.sceneApi.createSourceTexture(true);
        if (tex) {
          this.bgTexture = tex;
          this.bgFromSource = true;
          this.opts.sceneApi.arSetCameraBackground(tex);
        }
      }

      this.poseFilter =
        this.opts.poseSmoothing === false ? null : new PoseFilter(this.opts.poseSmoothing ?? {});
      this.reportedState = ViroTrackingState.Unavailable;
      this.degradedFrames = 0;
      this.lostFrames = 0;

      this.startImu();

      this.running = true;
      this.loop();
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      this.opts.onError?.(error);
      this.stop();
      throw error;
    }
  }

  /** Stops capture, releases the camera, and tears down the tracker. */
  stop(): void {
    this.running = false;
    this.setContentHidden(false);
    this.lostFrames = 0;
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
    if (this.imuHandler) {
      window.removeEventListener("devicemotion", this.imuHandler);
      this.imuHandler = null;
    }
    if (this.orientationHandler) {
      window.removeEventListener("deviceorientation", this.orientationHandler);
      this.orientationHandler = null;
    }
    if (this.stream) {
      for (const track of this.stream.getTracks()) track.stop();
      this.stream = null;
    }
    if (this.video) {
      this.video.pause();
      this.video.srcObject = null;
      // Playback loads through src rather than srcObject; clearing it releases
      // the decoded recording instead of leaving it held by a detached element.
      this.video.removeAttribute("src");
      this.video.load();
      this.video.remove();
      this.video = null;
    }
    if (this.bgTexture) {
      this.opts.sceneApi.destroyTexture(this.bgTexture);
      this.bgTexture = 0;
    }
    this.bgFromSource = false;
    if (this.opts.maxFrameRate) this.opts.sceneApi.setMaxFrameRate(0);
    this.poseFilter = null;
    if (this.engine) {
      try {
        this.engine.stop();
        this.engine.delete();
      } catch {
        /* engine may already be gone */
      }
      this.engine = null;
    }
    this.module = null;
    this.canvas = null;
    this.ctx = null;
    this.planeSnapshot.clear();
    this.lastPlanes = [];
    this.appliedIntrinsics = null;
    this.lumaFrames = null;
    this.lumaTurns = 0;
    this.lastFrameTime = -1;
    this.presentedFrames = -1;
    this.trackedPresented = -1;
    this.lumaCopy = null;
    this.turnCopy = null;
  }

  private async resolveSlamFactory(): Promise<SlamWasmFactory> {
    if (!this.opts.loadSlam) return loadBundledSlam(this.opts.slamBaseUrl);
    const loaded = await this.opts.loadSlam();
    if (typeof loaded === "function") return loaded;
    if (loaded && typeof loaded.default === "function") return loaded.default;
    throw new Error("loadSlam did not resolve to a tracking-engine factory");
  }

  /**
   * Hand the renderer the camera the poses were solved in.
   *
   * Without intrinsics virocore builds its projection from a fixed 60-degree
   * vertical field of view. The camera image is drawn as a screen-space surface
   * and fills the viewport either way, so a mismatch never shows up in the feed
   * — it shows up as 3-D content standing somewhere other than where it was
   * anchored, by a little near the centre of the frame and by hundreds of
   * pixels toward the edges. A 56-degree camera through a 60-degree frustum is
   * a 7% error in every projected coordinate.
   */
  private applyIntrinsics(intr: SlamIntrinsics, width: number, height: number): void {
    const applied = this.opts.sceneApi.arSetCameraIntrinsics(
      intr.fx, intr.fy, intr.cx, intr.cy, width, height,
    );
    // Only when the renderer took them. On the fallback path it is projecting
    // through its assumed 60 degrees, and hitTest has to assume the same thing
    // or the two disagree in the opposite direction.
    this.appliedIntrinsics = applied ? { intr, width, height } : null;
    if (!applied) {
      this.opts.onError?.(
        new Error(
          "this virocore build has no viroARSetCameraIntrinsics; the scene is " +
            "projected through an assumed 60 degree field of view and will not " +
            "line up with the camera image",
        ),
      );
    }
  }

  private resolveIntrinsics(
    width: number,
    height: number,
    delivered?: { width: number; height: number },
  ): SlamIntrinsics {
    const given = this.opts.intrinsics;
    if (given) {
      // Scale a calibration measured at another resolution onto this capture,
      // the same way the playback path does. Without `intrinsicsSize` the
      // numbers are taken to describe the delivered frame — the camera stream,
      // which the tracker now sees downscaled.
      const from = this.opts.intrinsicsSize ?? delivered;
      if (!from || from.width <= 0 || from.height <= 0) return given;
      const sx = width / from.width;
      const sy = height / from.height;
      return {
        ...given,
        fx: given.fx * sx,
        fy: given.fy * sy,
        cx: given.cx * sx,
        cy: given.cy * sy,
      };
    }

    // No calibration, so this is an assumption — but an aspect-aware one, which
    // the previous `0.9 * width` was not.
    //
    // That form gives the same focal in pixels for a 640x480 frame and a 480x853
    // one, and a single camera cannot have both: getUserMedia crops the sensor to
    // whatever aspect was asked for, and cropping changes the field of view
    // without changing the focal length. What survives a crop is the focal per
    // pixel along the axis the crop *kept*, which for any aspect more elongated
    // than the sensor's is the long axis of the delivered frame.
    //
    // The constant is measured rather than assumed. A SensorRecorder capture from
    // an iPhone rear wide camera reports fx = fy = 1357.41 px on a 1920x1440
    // frame, so f = 0.707 * (long axis). The old value implied a 58 degree
    // horizontal field of view where that camera has 70.6, which made the focal
    // 27% too long on the documented 640x480 default — and a focal that is wrong
    // warps triangulation in a way that shows up as reconstructed camera height
    // drifting, which reads as content floating rather than as a calibration bug.
    //
    // Still only a default. Measured across three recordings from one phone the
    // best-fitting focal varied by a factor of 1.6, which suggests the browser
    // does not always hand over the same crop. Pass `intrinsics` when you know
    // them; this only makes the fallback less wrong.
    const SENSOR_FOCAL_PER_LONG_AXIS_PX = 0.707;
    const f = SENSOR_FOCAL_PER_LONG_AXIS_PX * Math.max(width, height);
    return { fx: f, fy: f, cx: width / 2, cy: height / 2 };
  }

  private startImu(): void {
    if (typeof window === "undefined" || !("DeviceMotionEvent" in window)) return;
    const accelSign = isApplePlatform() ? -1 : 1;
    const gyroWebKit = isApplePlatform();
    const handler = (e: DeviceMotionEvent) => {
      if (!this.engine) return;
      const a = e.accelerationIncludingGravity;
      const r = e.rotationRate;
      if (!a || !r) return;
      const ts = performance.now() / 1000;
      const deg = Math.PI / 180;
      // Device frame, as tinyvio wants it; the camera's axes are applied by the
      // engine through cameraFromDevice, not here. See deviceGyro for why the
      // components are read differently on Apple.
      const [gx, gy, gz] = deviceGyro(r, gyroWebKit).map((v) => v * deg);
      this.engine.feedImu(
        ts,
        accelSign * (a.x ?? 0),
        accelSign * (a.y ?? 0),
        accelSign * (a.z ?? 0),
        gx,
        gy,
        gz,
      );
    };
    window.addEventListener("devicemotion", handler);
    this.imuHandler = handler;

    // The platform's fused "up", which the engine prefers over its own
    // low-passed accelerometer when it has one: the accelerometer cannot tell
    // gravity from the hand carrying the phone, so its up wanders exactly when
    // tracking is lost and the rotation is all there is. Third row of the W3C
    // Rz(alpha) Rx(beta) Ry(gamma), i.e. world "away from the earth" in device
    // axes; the same expression as tinyvio's web/host.js.
    if (typeof this.engine?.setFusedUp !== "function" || !("DeviceOrientationEvent" in window)) return;
    const onOrientation = (e: DeviceOrientationEvent) => {
      if (!this.engine?.setFusedUp || e.beta === null || e.gamma === null) return;
      const b = (e.beta * Math.PI) / 180;
      const g = (e.gamma * Math.PI) / 180;
      const cb = Math.cos(b);
      this.engine.setFusedUp(-cb * Math.sin(g), Math.sin(b), cb * Math.cos(g));
    };
    window.addEventListener("deviceorientation", onOrientation);
    this.orientationHandler = onOrientation;
  }

  /**
   * Boot the replay path: a hidden <video> over the recording, a canvas to read
   * it back through, and nothing else. No getUserMedia, no engine, no IMU
   * listener, no rAF -- the caller drives with renderPlaybackFrame().
   */
  private async startPlayback(src: ArPlaybackSource): Promise<void> {
    try {
      const video = document.createElement("video");
      video.playsInline = true;
      video.muted = true;
      video.preload = "auto";
      video.src = src.videoUrl;
      video.setAttribute("aria-hidden", "true");
      // Same reason as the live path: a detached <video> paints black in some
      // browsers, so it is attached and hidden rather than kept out of the DOM.
      Object.assign(video.style, {
        position: "fixed", top: "0", left: "0", width: "1px", height: "1px",
        opacity: "0", pointerEvents: "none",
      });
      document.body.appendChild(video);
      await new Promise<void>((resolve, reject) => {
        video.onloadeddata = () => resolve();
        video.onerror = () => reject(new Error(`could not load ${src.videoUrl}`));
      });

      const canvas = document.createElement("canvas");
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      this.video = video;
      this.canvas = canvas;
      this.ctx = canvas.getContext("2d", { willReadFrequently: true });

      // The same two calls the live path makes, and for the same reason: the AR
      // subsystem has to be up before a pose lands, and the camera-background
      // pipeline sizes itself from the image dimensions. Without them the
      // background texture is uploaded into a pipeline that is not expecting
      // one, and the scene composites over black — which looks like a video
      // decoding problem and is not.
      this.opts.sceneApi.initAR();
      // Scale to the decoded size: the recording's header reports intrinsics
      // for the capture resolution, which need not be what the <video> hands
      // over.
      // Rotate into the orientation the canvas is actually in before scaling to
      // it. Computing the factors across mismatched orientations made them
      // anisotropic and wrong: on a -90 recording fx came out 44% short and fy
      // 78% long, from intrinsics whose two axes are equal.
      const rotated = src.intrinsics && src.intrinsicsSize
        ? rotateIntrinsics(src.intrinsics, src.intrinsicsSize, src.intrinsicsRotation ?? 0)
        : null;
      const from = rotated?.size ?? src.intrinsicsSize;
      const sx = from && from.width > 0 ? canvas.width / from.width : 1;
      const sy = from && from.height > 0 ? canvas.height / from.height : 1;
      const base = rotated?.intrinsics ?? src.intrinsics;
      const intr: SlamIntrinsics = base
        ? { fx: base.fx * sx, fy: base.fy * sy, cx: base.cx * sx, cy: base.cy * sy }
        : this.resolveIntrinsics(canvas.width, canvas.height);
      this.applyIntrinsics(intr, canvas.width, canvas.height);

      this.running = true;
      this.opts.onStatus?.(ViroTrackingState.Normal, 1);
    } catch (e) {
      this.opts.onError?.(e instanceof Error ? e : new Error(String(e)));
      throw e;
    }
  }

  /**
   * Seek to one recorded frame, inject its pose, and paint it as the camera
   * background. Resolves once the video has actually decoded that frame, so a
   * caller can screenshot immediately afterwards without racing the decoder.
   *
   * Returns false past the end of the recording.
   */
  async renderPlaybackFrame(index: number): Promise<boolean> {
    const src = this.opts.playback;
    const { video, canvas, ctx } = this;
    if (!src || !video || !canvas || !ctx) return false;
    const frame = src.frames[index];
    if (!frame) return false;

    // Wait for the decoder, but only when there is something to wait for.
    // Assigning currentTime the value it already holds is not guaranteed to
    // produce a `seeked` — a recording with two frames at the same timestamp,
    // or a caller re-rendering the frame it just rendered, would then wait for
    // an event that never arrives and hang the whole replay. An `error` is the
    // other way this never resolves, so it ends the wait too.
    const alreadyThere =
      Math.abs(video.currentTime - frame.t) < 1e-6 &&
      video.readyState >= video.HAVE_CURRENT_DATA;
    if (!alreadyThere) {
      await new Promise<void>((resolve, reject) => {
        const done = () => {
          video.removeEventListener("seeked", done);
          video.removeEventListener("error", failed);
          resolve();
        };
        const failed = () => {
          video.removeEventListener("seeked", done);
          video.removeEventListener("error", failed);
          reject(new Error(`playback: decoding failed while seeking to ${frame.t}s`));
        };
        video.addEventListener("seeked", done);
        video.addEventListener("error", failed);
        video.currentTime = frame.t;
      });
    }

    const w = canvas.width;
    const h = canvas.height;
    ctx.drawImage(video, 0, 0, w, h);
    const rgba = ctx.getImageData(0, 0, w, h).data;

    // A frame the tracker did not hold has no pose worth drawing against.
    // Unavailable holds the last tracked pose, which is what the live path does
    // through a dropout. (Limited would now apply this frame's rotation.)
    const state = frame.tracked === false
      ? ViroTrackingState.Unavailable
      : ViroTrackingState.Normal;
    // The pose describes the sensor-native camera; the background is the
    // rotated frame. Roll the camera to match, or content renders in the right
    // world position and the wrong place on screen.
    const roll = rollForDisplay(src.intrinsicsRotation ?? 0);
    const q = quatMulLocal(frame.q, roll);
    this.opts.sceneApi.arSetPose(
      q[0], q[1], q[2], q[3],
      frame.p[0], frame.p[1], frame.p[2], state,
    );
    this.lastCamPos = [frame.p[0], frame.p[1], frame.p[2]];
    this.lastCamQuat = [q[0], q[1], q[2], q[3]];

    const planes = src.planes?.[index];
    if (planes) {
      this.lastPlanes = planes;
      this.opts.onAnchorsUpdated?.(planes);
    }

    if (this.opts.showCameraBackground !== false) {
      this.updateCameraBackground(rgba, w, h);
    }
    this.playbackIndex = index;
    return true;
  }

  /**
   * The camera's latest tracked pose, in virocore world space.
   *
   * The session feeds this to the renderer through `arSetPose` and the renderer
   * hands nothing back, so this is the only place it can be read. Spatial audio
   * needs it: a Web Audio listener left at the origin pans every sound against
   * a listener who never moves.
   */
  get cameraPose(): {
    position: Vec3;
    quaternion: [number, number, number, number];
  } {
    const [px, py, pz] = this.lastCamPos;
    const [qx, qy, qz, qw] = this.lastCamQuat;
    return { position: [px, py, pz], quaternion: [qx, qy, qz, qw] };
  }

  /** How many frames the loaded recording has. */
  get playbackFrameCount(): number {
    return this.opts.playback?.frames.length ?? 0;
  }

  private loop = (): void => {
    if (!this.running) return;
    this.rafId = requestAnimationFrame(this.loop);
    this.processFrame();
  };

  private processFrame(): void {
    const { video, canvas, ctx, engine, module } = this;
    if (!video || !canvas || !ctx || !engine || !module || this.frameBusy) return;
    if (video.readyState < video.HAVE_CURRENT_DATA) return;

    const w = canvas.width;
    const h = canvas.height;
    const ts = performance.now() / 1000;

    // A canvas copy of the camera frame is a GPU readback that cost about 35 ms
    // a frame on a Pixel 6 Pro (willReadFrequently keeps the canvas on the CPU);
    // a VideoFrame hands over its luma plane, the grayscale the tracker wants,
    // in under a millisecond.
    const frame = this.openLumaFrame(video);
    if (frame && this.lumaFrames) {
      // The page can run faster than the camera. A frame already tracked holds
      // nothing new, and a second pass over it gives the tracker a wrong motion.
      if (frame.timestamp === this.lastFrameTime) {
        frame.close();
        return;
      }
      this.lastFrameTime = frame.timestamp;
      this.frameBusy = true;
      this.readLuma(frame)
        .then(
          (luma) => {
            if (this.running && this.engine === engine) {
              const turns = this.lumaTurns;
              const gray = turns & 1 ? this.scaleLuma(luma, h, w) : this.scaleLuma(luma, w, h);
              // Only the planes can be turned. If they cannot fill the feed,
              // the video element does, which the browser turns itself.
              this.track(this.turnLuma(gray, w, h), w, h, ts, null, turns ? video : frame, this.lumaPlanes);
            }
          },
          // Only a failed read falls back to the canvas copy; a tracking error surfaces.
          () => {
            this.lumaFrames = false;
          },
        )
        .finally(() => {
          frame.close();
          this.frameBusy = false;
        });
      return;
    }

    // The same skip for the canvas copy, which costs more a frame than the
    // tracker does on an iPhone. If the count stops arriving, every display
    // frame is tracked again, as before.
    if (this.presentedFrames >= 0 && performance.now() - this.presentedAt < VIDEO_FRAME_STALE_MS) {
      if (this.presentedFrames === this.trackedPresented) {
        frame?.close();
        return;
      }
      this.trackedPresented = this.presentedFrames;
    }

    ctx.drawImage(video, 0, 0, w, h);
    const rgba = ctx.getImageData(0, 0, w, h).data;

    // RGBA → grayscale (Rec.601 integer weights), row-major top-left origin.
    const gray = new Uint8Array(w * h);
    for (let i = 0; i < gray.length; i++) {
      const ri = i * 4;
      gray[i] = (rgba[ri] * 77 + rgba[ri + 1] * 150 + rgba[ri + 2] * 29) >> 8;
    }
    if (frame) this.probeTurns(frame, gray, w, h);
    this.track(gray, w, h, ts, rgba, video);
  }

  /**
   * Safari does not say how a camera frame's planes are turned against the
   * picture it shows. Finds the turn by comparing them with `gray`, the canvas
   * copy of the same picture. A blank or symmetric picture fits no turn
   * clearly; lumaFrames then stays undecided and a later frame is tried.
   */
  private probeTurns(frame: VideoFrame, gray: Uint8Array, w: number, h: number): void {
    this.turnsProbe = true;
    const upright = cellMeans(gray, 0, w, w, h);
    this.readLuma(frame)
      .then(
        (luma) => {
          if (!this.running || !this.lumaCopy || this.lumaFrames !== null) return;
          const planes = cellMeans(this.lumaCopy, luma.offset, luma.stride, luma.width, luma.height);
          const turns = luma.width > luma.height === w > h ? 0 : 1;
          const fit = turnedCorrelation(upright, planes, turns);
          const opposite = turnedCorrelation(upright, planes, turns + 2);
          if (Math.max(fit, opposite) < TURN_MATCH || Math.abs(fit - opposite) < TURN_MARGIN) return;
          this.lumaTurns = fit > opposite ? turns : turns + 2;
          this.lumaFrames = true;
        },
        () => {
          this.lumaFrames = false;
        },
      )
      .finally(() => {
        frame.close();
        this.turnsProbe = false;
      });
  }

  /** Counts the camera's frames where the browser reports them. */
  private watchVideoFrames(video: HTMLVideoElement): void {
    if (typeof video.requestVideoFrameCallback !== "function") return;
    const onFrame = (_now: number, meta: VideoFrameCallbackMetadata): void => {
      if (this.video !== video) return;
      this.presentedFrames = meta.presentedFrames;
      this.presentedAt = performance.now();
      video.requestVideoFrameCallback(onFrame);
    };
    video.requestVideoFrameCallback(onFrame);
  }

  /**
   * The camera frame as a VideoFrame whose first plane is 8-bit luma, or null.
   * While lumaFrames is still null the frame is one for probeTurns.
   */
  private openLumaFrame(video: HTMLVideoElement): VideoFrame | null {
    if (this.lumaFrames === false || this.turnsProbe || typeof VideoFrame !== "function") return null;
    // The RGBA background path needs the canvas copy anyway.
    if (this.opts.showCameraBackground !== false && !this.bgFromSource) return null;
    let frame: VideoFrame;
    try {
      frame = new VideoFrame(video);
    } catch {
      return null;
    }
    if (this.lumaFrames === null) {
      const r = frame.visibleRect;
      const meta = frame as VideoFrame & { rotation?: number; flip?: boolean };
      const usable = !!r && LUMA_FORMATS.has(frame.format ?? "") && !meta.rotation && !meta.flip;
      if (usable && meta.rotation === undefined) return frame;
      this.lumaFrames = usable && r.width > r.height === video.videoWidth > video.videoHeight;
      if (!this.lumaFrames) {
        frame.close();
        return null;
      }
    }
    return frame;
  }

  /** Copies the frame's planes into lumaCopy and returns where the luma plane lies in it. */
  private async readLuma(frame: VideoFrame): Promise<LumaPlane> {
    const size = frame.allocationSize();
    if (!this.lumaCopy || this.lumaCopy.length < size) this.lumaCopy = new Uint8Array(size);
    const layout = await frame.copyTo(this.lumaCopy);
    const { width, height } = frame.visibleRect!;
    this.lumaPlanes = this.planeUploads ? yuvPlanes(frame, layout, width, height, this.lumaTurns) : null;
    return { offset: layout[0].offset, stride: layout[0].stride, width, height };
  }

  /**
   * The luma plane in lumaCopy scaled to w x h; a 2x reduction averages each 2x2
   * block. Null when the engine scaled it into its own frame buffer instead.
   */
  private scaleLuma(luma: LumaPlane, w: number, h: number): Uint8Array | null {
    const { engine, module } = this;
    const src = this.lumaCopy!;
    const { offset, stride, width: sw, height: sh } = luma;
    if (engine?.allocLumaBuffer && engine.scaleLuma && module) {
      const length = stride * (sh - 1) + sw;
      const ptr = engine.allocLumaBuffer(length);
      // Read HEAPU8 after the allocation: it detaches when WASM memory grows.
      module.HEAPU8.set(src.subarray(offset, offset + length), ptr);
      if (engine.scaleLuma(sw, sh, stride, w, h)) return null;
    }
    const gray = new Uint8Array(w * h);
    if (sw === w * 2 && sh === h * 2) {
      for (let y = 0; y < h; y++) {
        const r0 = offset + y * 2 * stride;
        const r1 = r0 + stride;
        const o = y * w;
        for (let x = 0; x < w; x++) {
          const c = x * 2;
          gray[o + x] = (src[r0 + c] + src[r0 + c + 1] + src[r1 + c] + src[r1 + c + 1] + 2) >> 2;
        }
      }
      return gray;
    }
    const sx = sw / w;
    const sy = sh / h;
    for (let y = 0; y < h; y++) {
      const fy = Math.max(0, (y + 0.5) * sy - 0.5);
      const y0 = Math.min(sh - 1, Math.floor(fy));
      const y1 = Math.min(sh - 1, y0 + 1);
      const wy = fy - y0;
      const r0 = offset + y0 * stride;
      const r1 = offset + y1 * stride;
      for (let x = 0; x < w; x++) {
        const fx = Math.max(0, (x + 0.5) * sx - 0.5);
        const x0 = Math.min(sw - 1, Math.floor(fx));
        const x1 = Math.min(sw - 1, x0 + 1);
        const wx = fx - x0;
        const top = src[r0 + x0] + (src[r0 + x1] - src[r0 + x0]) * wx;
        const bottom = src[r1 + x0] + (src[r1 + x1] - src[r1 + x0]) * wx;
        gray[y * w + x] = top + (bottom - top) * wy;
      }
    }
    return gray;
  }

  /**
   * The scaled luma turned upright, to w x h. As with scaleLuma, a null `gray`
   * is the engine's frame buffer, and the result is left there.
   */
  private turnLuma(gray: Uint8Array | null, w: number, h: number): Uint8Array | null {
    const turns = this.lumaTurns;
    if (!turns) return gray;
    const n = w * h;
    let src = gray;
    let dst: Uint8Array;
    let at = 0;
    if (src) {
      dst = new Uint8Array(n);
    } else {
      const { engine, module } = this;
      if (!engine || !module) return null;
      at = engine.allocFrameBuffer(n);
      dst = module.HEAPU8;
      if (!this.turnCopy || this.turnCopy.length < n) this.turnCopy = new Uint8Array(n);
      this.turnCopy.set(dst.subarray(at, at + n));
      src = this.turnCopy;
    }
    if (turns === 2) {
      for (let i = 0; i < n; i++) dst[at + i] = src[n - 1 - i];
    } else {
      // The source is h wide and w tall. Its rows become columns: from the
      // right for one turn, from the left and bottom-up for three.
      for (let sy = 0; sy < w; sy++) {
        const row = sy * h;
        if (turns === 1) {
          const column = at + w - 1 - sy;
          for (let sx = 0; sx < h; sx++) dst[column + sx * w] = src[row + sx];
        } else {
          const column = at + sy + (h - 1) * w;
          for (let sx = 0; sx < h; sx++) dst[column - sx * w] = src[row + sx];
        }
      }
    }
    return gray ? dst : null;
  }

  /** A null `gray` means the frame is already in the engine's frame buffer. */
  private track(
    gray: Uint8Array | null,
    w: number,
    h: number,
    ts: number,
    rgba: Uint8ClampedArray | null,
    source: TexImageSource,
    planes: ViroYuvPlanes | null = null,
  ): void {
    const { engine, module } = this;
    if (!engine || !module) return;
    if (gray) {
      const ptr = engine.allocFrameBuffer(gray.length);
      // Re-read HEAPU8: it detaches when WASM memory grows.
      module.HEAPU8.set(gray, ptr);
    }
    const err = engine.processFrame(w, h, w, ts);
    if (err !== 0) return;

    const status = engine.getStatus();
    const state = slamStatusToTrackingState(status);
    const confidence = engine.poseConfidence
      ? (engine.poseConfidence() as PoseConfidence)
      : undefined;
    const reason = engine.trackingReason
      ? (engine.trackingReason() as TrackingReason)
      : TrackingReason.None;
    // Tracking that holds but says why it is struggling is ARKit's limited
    // state: excessive motion, too few features or too little light while the
    // pose still comes. Reported as Normal, the reason never reached the app,
    // which only hears a reason with a degraded state.
    const reportedState =
      state === ViroTrackingState.Normal && DEGRADING_REASONS.has(reason) ? ViroTrackingState.Limited : state;
    this.reportStatus(reportedState, engine.trackingQuality(), {
      confidence: confidence ?? (state === ViroTrackingState.Normal ? PoseConfidence.Full : PoseConfidence.None),
      reason,
    });

    // Without an IMU (desktop) the tracker never starts, so `renderWhileLimited`
    // forces Normal into the renderer (real state still goes to onStatus) — a
    // dev/preview aid.
    const injectedState = this.opts.renderWhileLimited
      ? ViroTrackingState.Normal
      : rendererTrackingState(state, confidence);

    // Convert pose (Z-up/OpenCV) → virocore (Y-up/GL), smooth, and inject. A
    // held frame (Unavailable) is not fed to the filter: virocore ignores its
    // pose, and the filter should resume from the last one that was drawn.
    const slamQuat: Quat = [engine.poseQx(), engine.poseQy(), engine.poseQz(), engine.poseQw()];
    let pos: Vec3 = quatRotateVec(FRAME_Q, [engine.posePx(), engine.posePy(), engine.posePz()]);
    let rot = quatMul(quatMul(FRAME_Q, slamQuat), CAM_FLIP);
    if (this.poseFilter && injectedState !== ViroTrackingState.Unavailable) {
      const smoothed = this.poseFilter.apply(ts, pos, rot);
      pos = smoothed.position;
      rot = smoothed.rotation;
    }
    const [px, py, pz] = pos;
    const [qx, qy, qz, qw] = rot;
    this.opts.sceneApi.arSetPose(qx, qy, qz, qw, px, py, pz, injectedState);
    this.updateLostVisibility(injectedState);
    // Mirror what the renderer draws, so hitTest unprojects through it.
    if (injectedState === ViroTrackingState.Normal) this.lastCamPos = [px, py, pz];
    if (injectedState !== ViroTrackingState.Unavailable) this.lastCamQuat = [qx, qy, qz, qw];

    if (this.opts.detectPlanes) {
      this.emitPlanes();
    }
    if (this.pointCloudOn) {
      this.emitPointCloud();
    }

    if (this.opts.showCameraBackground !== false) {
      if (this.bgFromSource) {
        // The frame that was tracked, so the feed and the pose drawn over it agree.
        // Handing a CPU-backed camera frame to the GPU whole cost about 30 ms a
        // frame on a Pixel 6 Pro; its planes are already in lumaCopy.
        const filled =
          !!planes && !!this.lumaCopy && this.opts.sceneApi.updateTextureFromPlanes(this.bgTexture, this.lumaCopy, planes);
        if (planes && !filled) this.planeUploads = false;
        if (!filled) this.opts.sceneApi.updateTextureFromSource(this.bgTexture, source);
      } else if (rgba) {
        this.updateCameraBackground(rgba, w, h);
      }
    }
  }

  /**
   * Hide the scene's content after LOST_HIDE_FRAMES held frames in a row and
   * show it again on the first frame the renderer draws from a fresh pose.
   * The camera background is not a scene node, so the feed keeps drawing.
   */
  private updateLostVisibility(injectedState: ViroTrackingState): void {
    if (this.opts.hideContentWhenLost === false) return;
    if (injectedState !== ViroTrackingState.Unavailable) {
      this.lostFrames = 0;
      this.setContentHidden(false);
      return;
    }
    if (++this.lostFrames >= LOST_HIDE_FRAMES) this.setContentHidden(true);
  }

  private setContentHidden(hidden: boolean): void {
    if (hidden === this.contentHidden) return;
    const root = this.opts.sceneApi.getRootNode();
    if (!root) return;
    this.opts.sceneApi.setNodeVisible(root, !hidden);
    this.contentHidden = hidden;
  }

  /**
   * Hand onStatus the debounced state: out of Normal only after
   * STATUS_DEBOUNCE_FRAMES degraded frames in a row, back into it at once.
   */
  private reportStatus(
    state: ViroTrackingState,
    quality: number,
    detail: { confidence: PoseConfidence; reason: TrackingReason },
  ): void {
    if (state === ViroTrackingState.Normal) {
      this.degradedFrames = 0;
      this.reportedState = state;
    } else if (
      this.reportedState !== ViroTrackingState.Normal ||
      ++this.degradedFrames >= STATUS_DEBOUNCE_FRAMES
    ) {
      this.reportedState = state;
    }
    this.opts.onStatus?.(this.reportedState, quality, detail);
  }

  /**
   * Fetch the tracker's planes, convert to virocore (Y-up) space, and fire
   * onAnchorsUpdated when the set changes (added/removed/moved beyond epsilon).
   */
  private emitPlanes(): void {
    const engine = this.engine;
    if (!engine) return;
    const max = this.opts.maxPlanes ?? 10;
    const count = engine.fetchPlanes(max);

    const planes: ArPlaneAnchor[] = [];
    for (let i = 0; i < count; i++) {
      const center = quatRotateVec(FRAME_Q, [
        engine.planeCenterX(i),
        engine.planeCenterY(i),
        engine.planeCenterZ(i),
      ]);
      const normal = normalize(
        quatRotateVec(FRAME_Q, [engine.planeNormalX(i), engine.planeNormalY(i), engine.planeNormalZ(i)]),
      );
      const orient = quatFromUnitVectors([0, 1, 0], normal);
      const rotation = quatToEulerDeg(orient);
      const polygon = this.planePolygon(i, center, orient);
      planes.push({
        id: String(engine.planeId(i)),
        center,
        normal,
        rotation,
        width: engine.planeExtentX(i),
        height: engine.planeExtentZ(i),
        alignment: slamPlaneAlignment(engine.planeType(i)),
        confidence: engine.planeConfidence(i),
        ...(polygon ? { polygon } : {}),
      });
    }

    if (this.planesChanged(planes)) {
      this.planeSnapshot = new Map(planes.map((p) => [p.id, p]));
      this.lastPlanes = planes;
      this.opts.onAnchorsUpdated?.(planes);
    }
  }

  /**
   * Plane i's boundary as [x, z] in its local frame (the frame `rotation`
   * describes, around `center`), or undefined where the engine has none.
   */
  private planePolygon(i: number, center: Vec3, orient: Quat): [number, number][] | undefined {
    const engine = this.engine;
    const heap = this.module?.HEAPF32;
    if (!engine?.fetchPlaneBoundary || !engine.boundaryPtr || !heap) return undefined;
    const n = engine.fetchPlaneBoundary(i);
    if (n < 3) return undefined;
    // Re-read the view after the call: it detaches when the heap grows.
    const f32 = this.module!.HEAPF32!;
    const base = engine.boundaryPtr() >> 2;
    const inv: Quat = [-orient[0], -orient[1], -orient[2], orient[3]];
    const out: [number, number][] = [];
    for (let k = 0; k < n; k++) {
      // Z-up to Y-up is (x, y, z) -> (x, z, -y), FRAME_Q written out.
      const x = f32[base + 3 * k];
      const y = f32[base + 3 * k + 2];
      const z = -f32[base + 3 * k + 1];
      const local = quatRotateVec(inv, [x - center[0], y - center[1], z - center[2]]);
      out.push([local[0], local[2]]);
    }
    return out;
  }

  /** Read and publish the tracker's feature points (see the pointCloud option). */
  private emitPointCloud(): void {
    const engine = this.engine;
    if (!engine?.fetchPoints || !engine.pointsPtr || !engine.pointIdsPtr) return;
    const n = engine.fetchPoints(this.opts.maxPoints ?? 1000);
    const f32 = this.module?.HEAPF32;
    const u32 = this.module?.HEAPU32;
    if (!f32 || !u32) return;
    const p = engine.pointsPtr() >> 2;
    const q = engine.pointIdsPtr() >> 2;
    const xyz = new Float32Array(3 * n);
    for (let k = 0; k < n; k++) {
      xyz[3 * k] = f32[p + 3 * k];
      xyz[3 * k + 1] = f32[p + 3 * k + 2];
      xyz[3 * k + 2] = -f32[p + 3 * k + 1];
    }
    const ids = u32.slice(q, q + n);
    this.lastPoints = xyz;
    this.lastPointIds = ids;
    this.opts.sceneApi.arSetPointCloud?.(xyz, ids);
    if (this.opts.onPointCloudUpdated) {
      const points: [number, number, number][] = [];
      for (let k = 0; k < n; k++) points.push([xyz[3 * k], xyz[3 * k + 1], xyz[3 * k + 2]]);
      this.opts.onPointCloudUpdated({ points, identifiers: Array.from(ids) });
    }
  }

  /** Start or stop reading the point cloud (the pointCloud option, at runtime). */
  setPointCloudEnabled(enabled: boolean): void {
    this.pointCloudOn = enabled;
    if (!enabled) {
      this.lastPoints = new Float32Array(0);
      this.lastPointIds = new Uint32Array(0);
      this.opts.sceneApi.arSetPointCloud?.([], []);
    }
  }

  /** The most recent point cloud read, or empty. */
  getPointCloud(): ArPointCloud {
    const points: [number, number, number][] = [];
    for (let k = 0; k < this.lastPointIds.length; k++) {
      points.push([this.lastPoints[3 * k], this.lastPoints[3 * k + 1], this.lastPoints[3 * k + 2]]);
    }
    return { points, identifiers: Array.from(this.lastPointIds) };
  }

  private planesChanged(planes: ArPlaneAnchor[]): boolean {
    if (planes.length !== this.planeSnapshot.size) return true;
    const eps = 0.02; // 2 cm / 2 cm extent
    for (const p of planes) {
      const prev = this.planeSnapshot.get(p.id);
      if (!prev) return true;
      if (
        Math.abs(p.center[0] - prev.center[0]) > eps ||
        Math.abs(p.center[1] - prev.center[1]) > eps ||
        Math.abs(p.center[2] - prev.center[2]) > eps ||
        Math.abs(p.width - prev.width) > eps ||
        Math.abs(p.height - prev.height) > eps ||
        (p.polygon?.length ?? 0) !== (prev.polygon?.length ?? 0)
      ) {
        return true;
      }
    }
    return false;
  }

  /** The most recently emitted plane set. */
  getPlanes(): ArPlaneAnchor[] {
    return this.lastPlanes;
  }

  /**
   * The half-extents of the render frustum at unit depth, as VROARCameraWeb
   * builds them (VROARWeb.cpp::getView).
   *
   * This has to track that function rather than assume anything, because the
   * two are the same frustum seen from two sides: the renderer projects world
   * points onto the screen with it, and a hit test unprojects a screen point
   * back out through it. A ray built from a different frustum than the one that
   * drew the frame lands somewhere the user did not tap -- and the error is
   * smallest at the centre, which is exactly where it gets tested by hand and
   * looks fine.
   *
   * Until intrinsics existed both sides assumed a fixed 60-degree vertical
   * field of view and agreed by construction. They no longer do: the renderer
   * uses the real camera whenever ViroArSession has supplied one, which is
   * always. On the 640x480 default that is a 55.6-degree camera, so the old
   * assumption put every ray about 8% wide, plus a constant offset for the
   * principal point it ignored entirely.
   */
  private frustumAt(
    viewportW: number,
    viewportH: number,
  ): { l: number; r: number; t: number; b: number } {
    const aspect = viewportH > 0 ? viewportW / viewportH : 1;
    const i = this.appliedIntrinsics;

    let l: number, r: number, t: number, b: number;
    if (!(i && i.width > 0 && i.height > 0)) {
      // The same fallback the renderer takes when it has no intrinsics.
      t = b = Math.tan((30 * Math.PI) / 180);
      l = r = t * aspect;
      return { l, r, t, b };
    }
    l = i.intr.cx / i.intr.fx;
    r = (i.width - i.intr.cx) / i.intr.fx;
    t = i.intr.cy / i.intr.fy;
    b = (i.height - i.intr.cy) / i.intr.fy;

    // The image is cropped to fill the viewport, equal amounts off both ends of
    // the axis that does not fit (VROARCameraWeb::getView).
    const w = l + r;
    const h = t + b;
    if (aspect > w / h) {
      const c = (h - w / aspect) / 2;
      t -= c;
      b -= c;
    } else {
      const c = (w - h * aspect) / 2;
      l -= c;
      r -= c;
    }
    return { l, r, t, b };
  }

  /**
   * Cast a ray from the camera through a screen point and intersect the detected
   * planes, and, with the point cloud on, the nearest feature point to the ray.
   * Returns hits sorted nearest-first (virocore Y-up world space).
   * viewport dims are in the same pixels as screenX/screenY (top-left origin).
   */
  hitTest(screenX: number, screenY: number, viewportW: number, viewportH: number): ArHitResult[] {
    const f = this.frustumAt(viewportW, viewportH);
    // Off-axis, so the mapping is edge-to-edge rather than about a centre that
    // a real camera does not have: u=0 lands on the left half-extent, u=1 on
    // the right. With l==r and t==b this reduces to the symmetric ndc form.
    const u = viewportW > 0 ? screenX / viewportW : 0.5;
    const v = viewportH > 0 ? screenY / viewportH : 0.5;
    const dirCam: Vec3 = [-f.l + u * (f.l + f.r), f.t - v * (f.t + f.b), -1];
    const dir = normalize(quatRotateVec(this.lastCamQuat, dirCam));
    const origin = this.lastCamPos;

    const hits: ArHitResult[] = [];
    for (const p of this.lastPlanes) {
      const denom = dot(dir, p.normal);
      if (Math.abs(denom) < 1e-6) continue;
      const t = dot([p.center[0] - origin[0], p.center[1] - origin[1], p.center[2] - origin[2]], p.normal) / denom;
      if (t <= 0) continue;
      const hit: Vec3 = [origin[0] + dir[0] * t, origin[1] + dir[1] * t, origin[2] + dir[2] * t];
      hits.push({ anchorId: p.id, position: hit, normal: p.normal, distance: t, kind: "plane" });
    }
    // The feature point nearest the ray, as ARKit's featurePoint result: what a
    // tap can land on before any surface is detected, and on things that are
    // not flat. Within FEATURE_POINT_HIT_RAD of the ray, in front of the camera.
    const pts = this.lastPoints;
    let best = -1;
    let bestAngle = FEATURE_POINT_HIT_RAD;
    let bestT = 0;
    for (let k = 0; k < pts.length / 3; k++) {
      const v: Vec3 = [pts[3 * k] - origin[0], pts[3 * k + 1] - origin[1], pts[3 * k + 2] - origin[2]];
      const t = dot(v, dir);
      if (t <= 0) continue;
      const len = Math.hypot(v[0], v[1], v[2]);
      const angle = Math.acos(Math.min(1, t / len));
      if (angle < bestAngle) {
        bestAngle = angle;
        best = k;
        bestT = t;
      }
    }
    if (best >= 0) {
      hits.push({
        anchorId: "",
        position: [pts[3 * best], pts[3 * best + 1], pts[3 * best + 2]],
        normal: [-dir[0], -dir[1], -dir[2]],
        distance: bestT,
        kind: "featurePoint",
      });
    }
    return hits.sort((a, b) => a.distance - b.distance);
  }

  /**
   * Upload the current camera frame as the scene background texture. GL samples
   * with v=0 at the bottom while getImageData is top-row-first, so flip rows.
   * NOTE: this recreates a texture each frame; a future viroUpdateTexture path
   * would avoid the churn.
   */
  private updateCameraBackground(rgba: Uint8ClampedArray, w: number, h: number): void {
    // Upload rows as-is (top-first), matching ViroImage's orientation — the
    // texture/surface pipeline already samples correctly, so an extra flip here
    // would render the feed upside down.
    const tex = this.opts.sceneApi.createTextureRGBA(new Uint8Array(rgba), w, h, true);
    this.opts.sceneApi.arSetCameraBackground(tex);
    if (this.bgTexture) {
      this.opts.sceneApi.destroyTexture(this.bgTexture);
    }
    this.bgTexture = tex;
  }
}

/**
 * Requests DeviceMotion permission on iOS 13+ Safari, which requires a call
 * from a user gesture. Resolves true if motion events are available.
 */
export async function requestDeviceMotionPermission(): Promise<boolean> {
  const anyMotion = (globalThis as { DeviceMotionEvent?: unknown }).DeviceMotionEvent as
    | { requestPermission?: () => Promise<"granted" | "denied"> }
    | undefined;
  if (!anyMotion) return false;
  // Orientation is asked for alongside, inside the same gesture: a second
  // request after an await has lost it and is refused. Not fatal either way --
  // without it the engine falls back to the accelerometer's up.
  const anyOrientation = (globalThis as { DeviceOrientationEvent?: unknown }).DeviceOrientationEvent as
    | { requestPermission?: () => Promise<"granted" | "denied"> }
    | undefined;
  if (typeof anyOrientation?.requestPermission === "function") {
    anyOrientation.requestPermission().catch(() => undefined);
  }
  if (typeof anyMotion.requestPermission === "function") {
    try {
      const result = await anyMotion.requestPermission();
      return result === "granted";
    } catch {
      return false;
    }
  }
  return true; // non-iOS: no explicit permission needed
}
