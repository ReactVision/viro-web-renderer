/**
 * What the session hands the renderer and the UI each frame, driven by a fake
 * engine so every tracker state can be produced on demand.
 *
 * The renderer draws Normal with the full pose, keeps the rotation on Limited
 * and holds everything on Unavailable. These checks pin the session's side of
 * that contract: a relocalising frame whose rotation tinyvio still vouches for
 * goes through as Limited, a frame it does not is held, and the UI's state does
 * not flash through a short dropout.
 */
import assert from "node:assert/strict";
import { ViroArSession, PoseConfidence, SlamStatus, cameraFromDeviceQuat, deviceGyro } from "../dist/arSession.js";
import { PoseFilter } from "../dist/poseFilter.js";
import { ViroTrackingState } from "../dist/sceneApi.js";

let passed = 0;
function ok(name, fn) {
  fn();
  passed++;
  console.log(`  ok  ${name}`);
}

function fakeSession(opts = {}) {
  const calls = { poses: [], statuses: [], visibility: [], sourceUploads: 0, rgbaUploads: 0, planeUploads: 0, planesWork: true };
  const sceneApi = new Proxy(
    {
      arSetPose: (...a) => calls.poses.push({ q: a.slice(0, 4), p: a.slice(4, 7), state: a[7] }),
      getRootNode: () => 1,
      setNodeVisible: (node, visible) => calls.visibility.push(visible),
      updateTextureFromSource: () => { calls.sourceUploads++; return true; },
      updateTextureFromPlanes: () => { calls.planeUploads++; return calls.planesWork; },
      createTextureRGBA: () => { calls.rgbaUploads++; return 7; },
    },
    { get: (t, k) => t[k] ?? (() => 0) },
  );
  const s = new ViroArSession({
    sceneApi,
    loadSlam: () => {},
    onStatus: (state, quality, detail) => calls.statuses.push({ state, detail }),
    ...opts,
  });
  // What start() would have set up, minus the camera.
  s.video = { readyState: 4, HAVE_CURRENT_DATA: 2 };
  s.canvas = { width: 4, height: 4 };
  s.ctx = { drawImage() {}, getImageData: () => ({ data: new Uint8ClampedArray(64) }) };
  s.module = { HEAPU8: new Uint8Array(4096) };
  const frame = { status: SlamStatus.Running, confidence: PoseConfidence.Full, yaw: 0 };
  s.engine = {
    allocFrameBuffer: () => 0,
    processFrame: () => 0,
    getStatus: () => frame.status,
    poseConfidence: () => frame.confidence,
    trackingReason: () => 0,
    trackingQuality: () => 1,
    poseQx: () => 0, poseQy: () => 0,
    poseQz: () => Math.sin(frame.yaw / 2), poseQw: () => Math.cos(frame.yaw / 2),
    posePx: () => 0, posePy: () => 0, posePz: () => 0,
  };
  s.poseFilter = opts.poseSmoothing === false ? null : new PoseFilter(opts.poseSmoothing ?? {});
  const step = (status, confidence) => {
    frame.status = status;
    frame.confidence = confidence;
    s.processFrame();
  };
  return { s, calls, step, frame };
}

ok("graded confidence picks the renderer's state", () => {
  const { calls, step } = fakeSession({ poseSmoothing: false });
  step(SlamStatus.Running, PoseConfidence.Full);
  step(SlamStatus.Running, PoseConfidence.PositionNoScale);
  step(SlamStatus.Lost, PoseConfidence.RotationOnly);
  step(SlamStatus.Lost, PoseConfidence.None);
  step(SlamStatus.Initializing, PoseConfidence.None);
  assert.deepEqual(calls.poses.map((p) => p.state), [
    ViroTrackingState.Normal,
    ViroTrackingState.Normal,
    ViroTrackingState.Limited,
    ViroTrackingState.Unavailable,
    ViroTrackingState.Unavailable,
  ]);
});

ok("an engine that cannot grade is drawn only when Running", () => {
  const { s, calls, step } = fakeSession({ poseSmoothing: false });
  delete s.engine.poseConfidence;
  step(SlamStatus.Running, 0);
  step(SlamStatus.Initializing, 0);
  step(SlamStatus.Lost, 0);
  assert.deepEqual(calls.poses.map((p) => p.state), [
    ViroTrackingState.Normal,
    ViroTrackingState.Unavailable,
    ViroTrackingState.Unavailable,
  ]);
});

ok("renderWhileLimited still forces Normal", () => {
  const { calls, step } = fakeSession({ poseSmoothing: false, renderWhileLimited: true });
  step(SlamStatus.Initializing, PoseConfidence.None);
  assert.equal(calls.poses[0].state, ViroTrackingState.Normal);
});

ok("the reported state rides out a short dropout and comes back at once", () => {
  const { calls, step } = fakeSession({ poseSmoothing: false });
  step(SlamStatus.Running, PoseConfidence.Full);
  for (let i = 0; i < 5; i++) step(SlamStatus.Lost, PoseConfidence.RotationOnly);
  step(SlamStatus.Running, PoseConfidence.Full);
  assert.ok(calls.statuses.every((c) => c.state === ViroTrackingState.Normal));
  // The frame's own detail is not debounced.
  assert.equal(calls.statuses[1].detail.confidence, PoseConfidence.RotationOnly);
  for (let i = 0; i < 20; i++) step(SlamStatus.Lost, PoseConfidence.RotationOnly);
  assert.equal(calls.statuses.at(-1).state, ViroTrackingState.Unavailable);
  step(SlamStatus.Running, PoseConfidence.Full);
  assert.equal(calls.statuses.at(-1).state, ViroTrackingState.Normal);
});

ok("the feed is drawn from the source texture when there is one", () => {
  const withSource = fakeSession({ poseSmoothing: false });
  withSource.s.bgTexture = 5;
  withSource.s.bgFromSource = true;
  withSource.step(SlamStatus.Running, PoseConfidence.Full);
  assert.equal(withSource.calls.sourceUploads, 1);
  assert.equal(withSource.calls.rgbaUploads, 0);
  const without = fakeSession({ poseSmoothing: false });
  without.step(SlamStatus.Running, PoseConfidence.Full);
  assert.equal(without.calls.sourceUploads, 0);
  assert.equal(without.calls.rgbaUploads, 1);
});

ok("the feed is filled from the frame's planes until that fails once", () => {
  const { s, calls } = fakeSession({ poseSmoothing: false });
  s.bgTexture = 5;
  s.bgFromSource = true;
  s.lumaCopy = new Uint8Array(24);
  const planes = { width: 4, height: 4, nv12: true, layout: [{ offset: 0, stride: 4 }, { offset: 16, stride: 4 }], fullRange: true, matrix: 0 };
  const track = () => s.track(new Uint8Array(16), 4, 4, 0, null, {}, planes);
  track();
  assert.deepEqual([calls.planeUploads, calls.sourceUploads, s.planeUploads], [1, 0, true]);
  calls.planesWork = false;
  track();
  assert.deepEqual([calls.planeUploads, calls.sourceUploads, s.planeUploads], [2, 1, false]);
});

ok("the engine scales the luma plane when it can", () => {
  const { s } = fakeSession({ poseSmoothing: false });
  // A 4x2 plane, rows 6 bytes apart, starting 2 bytes in.
  s.lumaCopy = Uint8Array.from([9, 9, 10, 20, 30, 40, 9, 9, 50, 60, 70, 80]);
  const luma = { offset: 2, stride: 6, width: 4, height: 2 };
  assert.deepEqual([...s.scaleLuma(luma, 2, 1)], [35, 55]);
  const scaled = [];
  s.engine.allocLumaBuffer = () => 100;
  s.engine.scaleLuma = (...args) => scaled.push(args) > 1;
  // The engine refuses the first plane, so that one is still scaled here.
  assert.deepEqual([...s.scaleLuma(luma, 2, 1)], [35, 55]);
  assert.equal(s.scaleLuma(luma, 2, 1), null);
  assert.deepEqual(scaled[1], [4, 2, 6, 2, 1]);
  assert.deepEqual([...s.module.HEAPU8.subarray(100, 110)], [10, 20, 30, 40, 9, 9, 50, 60, 70, 80]);
});

ok("turned planes reach the tracker upright", () => {
  const { s } = fakeSession({ poseSmoothing: false });
  // 3 wide and 2 tall as scaled: rows 1 2 3 and 4 5 6.
  const scaled = Uint8Array.from([1, 2, 3, 4, 5, 6]);
  s.lumaTurns = 1;
  assert.deepEqual([...s.turnLuma(scaled, 2, 3)], [4, 1, 5, 2, 6, 3]);
  s.lumaTurns = 3;
  assert.deepEqual([...s.turnLuma(scaled, 2, 3)], [3, 6, 2, 5, 1, 4]);
  s.lumaTurns = 2;
  assert.deepEqual([...s.turnLuma(scaled, 3, 2)], [6, 5, 4, 3, 2, 1]);
  // Scaled by the engine: read from its frame buffer and left there.
  s.lumaTurns = 1;
  s.engine.allocFrameBuffer = () => 200;
  s.module.HEAPU8.set(scaled, 200);
  assert.equal(s.turnLuma(null, 2, 3), null);
  assert.deepEqual([...s.module.HEAPU8.subarray(200, 206)], [4, 1, 5, 2, 6, 3]);
});

// The turn of a frame's planes is found by comparing them with the picture.
{
  const w = 32;
  const h = 48;
  const gray = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) gray[y * w + x] = ((x >> 2) * 37 + (y >> 2) * 91) % 251;
  // The picture as planes h wide and w tall, `turns` quarter turns short of upright.
  const planesFor = (turns) => {
    const planes = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        planes[turns === 1 ? (w - 1 - x) * h + y : x * h + (h - 1 - y)] = gray[y * w + x];
      }
    }
    return planes;
  };
  const probe = async (picture, planes) => {
    const { s } = fakeSession({ poseSmoothing: false });
    s.running = true;
    const frame = {
      format: "NV12", colorSpace: {}, visibleRect: { width: h, height: w }, close() {},
      allocationSize: () => planes.length,
      copyTo: async (buffer) => { buffer.set(planes); return [{ offset: 0, stride: h }]; },
    };
    s.probeTurns(frame, picture, w, h);
    await new Promise((resolve) => setTimeout(resolve));
    return [s.lumaFrames, s.lumaTurns];
  };
  assert.deepEqual(await probe(gray, planesFor(1)), [true, 1]);
  assert.deepEqual(await probe(gray, planesFor(3)), [true, 3]);
  // A blank picture fits no turn, so the next frame is tried.
  const blank = new Uint8Array(w * h).fill(100);
  assert.deepEqual(await probe(blank, blank), [null, 0]);
  passed++;
  console.log("  ok  a frame's turn is found from the picture");
}

ok("PoseFilter smooths jitter at rest", () => {
  const f = new PoseFilter();
  let seed = 1;
  const noise = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 0.01;
  let rawVar = 0;
  let outVar = 0;
  for (let i = 0; i < 300; i++) {
    const p = [noise(), noise(), noise()];
    const out = f.apply(i / 60, p, [0, 0, 0, 1]).position;
    if (i > 30) {
      rawVar += p[0] ** 2;
      outVar += out[0] ** 2;
    }
  }
  assert.ok(outVar < rawVar * 0.3, `filtered variance ${outVar} vs raw ${rawVar}`);
});

ok("PoseFilter follows steady motion closely", () => {
  const f = new PoseFilter();
  let out;
  for (let i = 0; i <= 120; i++) out = f.apply(i / 60, [i / 60, 0, 0], [0, 0, 0, 1]).position;
  // 1 m/s for two seconds: lag well under 10 cm.
  assert.ok(2 - out[0] < 0.1, `lag ${2 - out[0]} m`);
});

ok("PoseFilter starts over after a gap and rotates the short way", () => {
  const f = new PoseFilter();
  f.apply(0, [0, 0, 0], [0, 0, 0, 1]);
  const after = f.apply(2, [5, 0, 0], [0, 0, 0, 1]).position;
  assert.deepEqual(after, [5, 0, 0]);
  const g = new PoseFilter();
  g.apply(0, [0, 0, 0], [0, 0, 0, 1]);
  // -q is the same rotation as q: the output must stay near identity.
  const r = g.apply(1 / 60, [0, 0, 0], [0, 0, 0, -1]).rotation;
  assert.ok(Math.abs(Math.abs(r[3]) - 1) < 1e-9, `w ${r[3]}`);
});

ok("content hides after a held stretch and comes back with the pose", () => {
  const { calls, step } = fakeSession({ poseSmoothing: false });
  step(SlamStatus.Running, PoseConfidence.Full);
  for (let i = 0; i < 14; i++) step(SlamStatus.Lost, PoseConfidence.None);
  assert.deepEqual(calls.visibility, [], "a short dropout keeps the content");
  step(SlamStatus.Lost, PoseConfidence.None);
  step(SlamStatus.Lost, PoseConfidence.None);
  assert.deepEqual(calls.visibility, [false], "hidden once, not every frame");
  step(SlamStatus.Lost, PoseConfidence.RotationOnly);
  assert.deepEqual(calls.visibility, [false, true], "a drawn pose shows it again");
});

ok("hideContentWhenLost: false leaves visibility alone", () => {
  const { calls, step } = fakeSession({ poseSmoothing: false, hideContentWhenLost: false });
  for (let i = 0; i < 40; i++) step(SlamStatus.Lost, PoseConfidence.None);
  assert.deepEqual(calls.visibility, []);
});

ok("stop() shows content it hid", () => {
  const { s, calls, step } = fakeSession({ poseSmoothing: false });
  for (let i = 0; i < 20; i++) step(SlamStatus.Lost, PoseConfidence.None);
  // The fake has no camera or textures to release.
  s.video = null;
  s.engine = null;
  s.stop();
  assert.deepEqual(calls.visibility, [false, true]);
});

// tinyvio's cameraFromDeviceForOrientation(angle), written out as matrices.
function quatToM3([x, y, z, w]) {
  return [
    [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
    [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
    [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)],
  ];
}
function tinyvioCameraFromDevice(deg) {
  const a = (-deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  // rot * diag(1, -1, -1)
  return [[c, s, 0], [s, -c, 0], [0, 0, -1]];
}

ok("camera-from-device matches tinyvio for every screen angle", () => {
  for (const angle of [0, 90, 180, 270, -90]) {
    const got = quatToM3(cameraFromDeviceQuat(angle));
    const want = tinyvioCameraFromDevice(angle);
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 3; c++) {
        assert.ok(Math.abs(got[r][c] - want[r][c]) < 1e-9, `angle ${angle} [${r}][${c}] ${got[r][c]} vs ${want[r][c]}`);
      }
    }
  }
  // Portrait, rear camera: camera X = device X, camera Y = device -Y (image
  // rows grow down the screen), camera Z = device -Z (looking out the back).
  const portrait = quatToM3(cameraFromDeviceQuat(0)).map((row) => row.map((v) => Math.round(v) + 0));
  assert.deepEqual(portrait, [[1, 0, 0], [0, -1, 0], [0, 0, -1]]);
});

ok("rotationRate is read per engine: WebKit in sensor order, others per spec", () => {
  const r = { alpha: 1, beta: 2, gamma: 3 };
  // WebKit fills alpha/beta/gamma with the X/Y/Z rates.
  assert.deepEqual(deviceGyro(r, true), [1, 2, 3]);
  // The spec: beta about X, gamma about Y, alpha about Z.
  assert.deepEqual(deviceGyro(r, false), [2, 3, 1]);
  assert.deepEqual(deviceGyro({ alpha: null, beta: null, gamma: null }, true), [0, 0, 0]);
});

ok("a tracked frame with a reason is Limited, as ARKit reports it", () => {
  const { s, calls, step } = fakeSession({ poseSmoothing: false });
  let reason = 0;
  s.engine.trackingReason = () => reason;
  step(SlamStatus.Running, PoseConfidence.Full);
  reason = 5; // excessive motion, pose still solved
  for (let i = 0; i < 20; i++) step(SlamStatus.Running, PoseConfidence.Full);
  assert.equal(calls.statuses.at(-1).state, ViroTrackingState.Limited);
  assert.equal(calls.statuses.at(-1).detail.reason, 5);
  // The renderer still draws the pose.
  assert.equal(calls.poses.at(-1).state, ViroTrackingState.Normal);
  reason = 2; // insufficient parallax is not one of ARKit's limited reasons
  step(SlamStatus.Running, PoseConfidence.Full);
  assert.equal(calls.statuses.at(-1).state, ViroTrackingState.Normal);
});

/** A fake heap holding plane boundaries and map points, as tinyvio lays them out. */
function withGeometry(session, { boundary, points, ids }) {
  const heap = new ArrayBuffer(4096);
  const f32 = new Float32Array(heap);
  const u32 = new Uint32Array(heap);
  // The frame's pixels go to address 0 (allocFrameBuffer), so start past them.
  f32.set(boundary.flat(), 64); // floats 64..
  f32.set(points.flat(), 256); // floats 256..
  u32.set(ids, 768); // uint32 768..
  session.module = { HEAPU8: new Uint8Array(heap), HEAPF32: f32, HEAPU32: u32 };
  Object.assign(session.engine, {
    fetchPlanes: () => 1,
    planeId: () => 4,
    planeCenterX: () => 1, planeCenterY: () => 2, planeCenterZ: () => -1.5, // Z-up: 1.5 m below
    planeNormalX: () => 0, planeNormalY: () => 0, planeNormalZ: () => 1,
    planeExtentX: () => 2, planeExtentZ: () => 1,
    planeType: () => 1, planeConfidence: () => 1,
    fetchPlaneBoundary: () => boundary.length,
    boundaryPtr: () => 64 * 4,
    fetchPoints: () => points.length,
    pointsPtr: () => 256 * 4,
    pointIdsPtr: () => 768 * 4,
  });
}

ok("live planes carry their boundary polygon in the plane's own frame", () => {
  let anchors = [];
  const { s, step } = fakeSession({ poseSmoothing: false, detectPlanes: true, onAnchorsUpdated: (a) => (anchors = a) });
  // A 2 x 1 rectangle around the centre, in the tracker's Z-up world.
  withGeometry(s, {
    boundary: [[0, 1.5, -1.5], [2, 1.5, -1.5], [2, 2.5, -1.5], [0, 2.5, -1.5]],
    points: [], ids: [],
  });
  step(SlamStatus.Running, PoseConfidence.Full);
  assert.equal(anchors.length, 1);
  const p = anchors[0];
  assert.deepEqual(p.center.map((v) => +v.toFixed(6)), [1, -1.5, -2]);
  // Y-up: x stays, the tracker's y becomes -z. Around the centre: x in [-1, 1], z in [-0.5, 0.5].
  const xs = p.polygon.map(([x]) => +x.toFixed(6)).sort((a, b) => a - b);
  const zs = p.polygon.map(([, z]) => +z.toFixed(6)).sort((a, b) => a - b);
  assert.deepEqual(xs, [-1, -1, 1, 1]);
  assert.deepEqual(zs, [-0.5, -0.5, 0.5, 0.5]);
});

ok("the point cloud reaches the renderer, the callback and hit tests", () => {
  const sent = [];
  let cloud = null;
  const { s, step } = fakeSession({
    poseSmoothing: false,
    pointCloud: true,
    onPointCloudUpdated: (c) => (cloud = c),
  });
  s.opts.sceneApi = new Proxy(s.opts.sceneApi, {
    get: (t, k) => (k === "arSetPointCloud" ? (xyz, ids) => sent.push([Array.from(xyz), Array.from(ids)]) : t[k]),
  });
  // One point 2 m straight ahead of an identity camera (Y-up: -Z), one off to the side.
  withGeometry(s, { boundary: [], points: [[0, 2, 0], [1, 2, 0]], ids: [11, 12] });
  s.engine.fetchPlanes = () => 0;
  step(SlamStatus.Running, PoseConfidence.Full);
  assert.deepEqual(cloud.identifiers, [11, 12]);
  assert.deepEqual(cloud.points[0].map((v) => +v.toFixed(6)), [0, 0, -2]);
  assert.equal(sent.length, 1);
  assert.deepEqual(sent[0][1], [11, 12]);
  // A renderer camera at the origin looking down -Z, as hitTest unprojects through.
  s.lastCamPos = [0, 0, 0];
  s.lastCamQuat = [0, 0, 0, 1];
  const hits = s.hitTest(50, 50, 100, 100);
  assert.equal(hits.length, 1);
  assert.equal(hits[0].kind, "featurePoint");
  assert.deepEqual(hits[0].position.map((v) => +v.toFixed(6)), [0, 0, -2]);
  assert.ok(Math.abs(hits[0].distance - 2) < 1e-6);
  s.setPointCloudEnabled(false);
  assert.equal(s.hitTest(50, 50, 100, 100).length, 0);
});

console.log(`session: all ${passed} checks passed`);
