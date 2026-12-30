# Changelog

## Unreleased

### Added

- **Models with Draco compressed meshes load (`KHR_draco_mesh_compression`).** `loadModel()` used to resolve false for them. The decoder is in the renderer, which grows by 144 KB (50 KB gzipped); there is no separate file to serve. Its licence is in `THIRD-PARTY-LICENSES.md`.
- **How much a chroma key removes can be set (`setMaterialChromaKeyRange`, viro#76).** The threshold and the fade were fixed at 0.1, which is still the default. `supportsChromaKeyRange` is false on an older WASM build.

### Fixed

- **A texture on a sphere that faces outward is no longer mirrored (`createSphere`, `createSphereEx`).** It was laid out to be read from inside, so a globe showed its continents reversed. An app that mirrored its picture to make up for this has to stop, and one that looks at a texture from inside a sphere should create it with `facesOutward` false. Spheres that already do, and 360 backgrounds, look the same.

## 1.5.2

Built on virocore 3.6.0's web build and the tinyvio engine of 1.5.0, both in this package.

### Fixed

- **A geometry whose vertices change keeps bounds that fit them.** virocore cached a geometry's bounds the first time they were asked for and kept them when its sources were replaced, so a geometry built empty and filled later, or one whose vertices changed, was culled and hit-tested against its old box. New sources now clear the cached bounds.

## 1.5.1

Built on virocore 3.5.1's web build and the tinyvio engine of 1.5.0, both in this package.

### Changed

- **`ViroSceneApi.setShaderOverrides()` and `applyShaderOverride()` take a `recursive` flag.** With `recursive` true, the default and the behaviour until now, the overrides reach the node's whole subtree; with false they reach only the node's own geometry, as the native `shaderOverrides` prop does on every component but `Viro3DObject`. The flag is passed to `viroSetShaderOverrides` and `viroApplyShaderOverride`, so it needs a renderer build whose bindings take the third argument; an older build ignores it and always reaches the subtree.

### Fixed

- **A shader that fails to compile no longer takes the page down.** virocore's web build aborted on a vertex or fragment shader that failed to compile (usually a bad shader modifier), which ended the whole page. The program is now deleted, the error logged and the elements using it skipped, and the failure is remembered so the shader is not compiled again every frame.

## 1.5.0

Built on virocore 3.5.0's web build and the tinyvio engine from its 12 December develop, both in this package.

### Added

- **A frame rate cap: `ViroSceneApi.setMaxFrameRate()` and the `maxFrameRate` session option.** `setMaxFrameRate(fps)` draws at most that many frames a second (0 draws on every display frame, as before; needs a renderer build with `viroSetMaxFrameRate`). `ViroArSession` takes `maxFrameRate`, sets the cap when a live session starts and clears it when the session stops. The camera and the pose change at the camera's rate, 30 on most phones, so drawing more often only smooths the scene's own animation and costs GPU time and heat. Default: no cap.
- **`ViroSceneApi.setShaderOverrides()`: shader overrides that can be cleared and re-applied.** It sets the whole list of override materials on a node at once, merged in order onto what its meshes draw at the time of the call, and an empty list puts their materials back. `applyShaderOverride()` keeps the materials from its first call as the baseline for good and has no way to undo a merge, so a node given new materials or a rebuilt geometry lost its override, and a removed override stayed. Needs a renderer build with `viroSetShaderOverrides`; on an older one it returns false and changes nothing.
- **A limit on the canvas pixel ratio: the `maxPixelRatio` renderer option.** `ViroWebRenderer.create()` and `resize()` size the canvas by the CSS size times `devicePixelRatio`; `maxPixelRatio` puts an upper limit on that ratio. An explicit `width` and `height` are used as given. On a Pixel 6 Pro (ratio 3.5, a 1440 x 2779 canvas) web AR drew 50 to 53 frames a second with 6 to 10 dropped; at a limit of 2.5 (1029 x 1985) it drew 60 with none dropped. Default: no limit.

### Changed

- **Web AR on Android: the camera feed is filled from the frame's planes.** Chrome on Android hands over camera frames that live in CPU memory, and giving one to WebGL whole made the browser convert and copy it, about 30 ms a frame on a Pixel 6 Pro, which held the page near 22 fps. `ViroArSession` now passes the Y and chroma planes it already copies for the tracker to `ViroSceneApi.updateTextureFromPlanes()`, and the GPU converts them (BT.601, BT.709 or BT.2020, full or limited range, read from the frame's `colorSpace`). I420 and NV12 frames take this path; any other format, a renderer build without `viroUpdateTextureFromYuv`, or a failed upload falls back to the source upload as before.
- **Web AR on Android: each camera frame is tracked once.** The session's loop runs on every display frame, which is now faster than the camera, so it tracked most camera frames twice (45 to 55 passes a second on a 30 fps camera on a Pixel 6 Pro). A second pass over the same image adds nothing and gives the tracker a wrong motion estimate. A frame whose timestamp was already tracked is now skipped, so the tracker and the feed upload run once per camera frame. This covers the VideoFrame path; the next entry covers the canvas path.
- **Web AR: the canvas path copies and tracks each camera frame once.** Where a frame's planes cannot be read (Safari, before the next entry), the session copied the camera picture through a 2D canvas, tracked it and uploaded the feed on every display frame. Where the browser has `requestVideoFrameCallback`, a display frame with no new camera frame now does nothing. On an iPhone 15 Pro (Safari 27.2) that work ran 36 to 40 times a second for a 30 fps camera, 6 to 10 of them on a picture already tracked; it now runs 30 times, and the page went from 38 to 48 fps with the phone still and from 36 to 43 while moving. If the frame count stops arriving for 250 ms, every display frame is tracked again, as before.
- **Web AR on Safari: camera frames are read as planes, as on Android.** A Safari camera frame's planes lie a quarter turn from the picture (1280x960 planes for a 960x1280 picture on an iPhone) and Safari does not say which way, so the session took the canvas path: a canvas copy and a feed upload from the video element, 13 to 14 ms a camera frame on an iPhone 15 Pro. `ViroArSession` now finds the turn once, by comparing the planes with one canvas copy of the same picture, and then reads the planes: it turns the scaled luma for the tracker, and sets `turns` on the planes it passes to `ViroSceneApi.updateTextureFromPlanes()`, so the GPU turns the feed in the draw that converts it (needs a renderer build with `viroSetSourceTextureRotation`; without it the feed is uploaded from the video element). On that iPhone (Safari 27.2) the page went from 48 to 60 fps with the phone still and from 43 to 60 while moving. The canvas path still runs until a picture with enough detail has been compared (a blank or symmetric picture fits no turn), and where there is no `VideoFrame`.
- **Web AR: the tracking engine scales the camera image.** `ViroArSession` scaled each frame's luma plane to the tracker's size in a JavaScript loop. It now copies the plane into the engine and calls `scaleLuma()` when the engine binds `allocLumaBuffer` and `scaleLuma` (tinyvio builds that include them), which does the same scaling in WASM, with SIMD at half size, and gives the same pixels. On a Pixel 6 Pro (960x1280 to 480x640) the time from the copied frame to the start of tracking went from 3.7 ms to 0.8 ms a frame. An engine without the pair is driven as before. Applies where frames take the luma path.
- **Web AR: a newer tinyvio tracking engine.** A tracker pass takes about half the time (on a Pixel 6 Pro in Chrome, 34 to 17 ms moving and 6.8 to 5.7 ms still); those changes give the same output bit for bit. Three change what it tracks:
  - The forward-backward check on tracked points now runs on the web, as documented: the binding's zero-filled config read as "off". More frames tracked on 20 of 24 phone replays, for about 4% more time a pass.
  - The triangulation parallax list is cleared each frame. It grew for the whole session and was sorted every frame, reaching 15 ms a frame after a minute.
  - Relocalisation stops once the map has been out of view for 30 frames, so turning onto unmapped ground starts a new map sooner (588 to 702 frames tracked of 1,167 on one replay).

## 1.4.1

Built on virocore 3.4.0's web build and the tinyvio engine of 1.4.0, both in this package; nothing changes shape.

### Fixed

- **A frame that throws is reported as an abort.** `onAbort`, `addAbortListener()` and `abortedWith` now also fire when the frame loop stops on an error, with the error's message as `reason` and the error itself as `cause`. A failed check inside the renderer ends that way: it reaches the page as an uncaught `RuntimeError: unreachable`, the loop schedules no further frame, and Emscripten's `onAbort` is never called, so a host listening for aborts heard nothing and the canvas froze. It can come frames after the `loadModel` that caused it resolved `true`. Model loads in flight settle as failed, as on any abort.
- **The WASM and tracking loaders build with any bundler.** `src/loader.ts` and `src/slamLoader.ts` pass the directory through a variable, so Vite and similar bundlers no longer warn that `../wasm/` "doesn't exist at build time"; the URL is resolved at runtime, as before.
- **Physics, from virocore 3.4.0's web build:** a box inferred from a scaled node keeps a solid core, and each body is added to and removed from the world once, so "Attempted to add the same physics body twice" is gone.
- **Docs: a Box shape's `params` in `sceneApi` are its full width, height and length,** not half of them.

## 1.4.0

Needs the virocore web build of 3.3.0 and the tinyvio engine of the same date; both ship in this package. Each new wrapper checks for its export and answers `false`, nothing or the old behaviour on an older binary; nothing existing changes shape.

### Added

- **AR point cloud:** the `pointCloud` and `maxPoints` options, `onPointCloudUpdated`, `setPointCloudEnabled` and `getPointCloud` read the tracker's feature points with stable ids, in metres. `arSetPointCloud` hands them to the renderer and `arDisplayPointCloud` draws them as particles, as `displayPointCloud` does natively.
- **AR hit tests return feature points:** with the point cloud on, the point nearest the ray (within about a degree) comes back as a `kind: "featurePoint"` result beside the plane hits, which now carry `kind: "plane"`.
- **AR planes from the live tracker carry `polygon`,** the boundary tinyvio detects, in the plane's local frame.
- **Cameras:** `setCameraFieldOfView`, a camera node's field of view across the viewport's longer side (0 returns to the default).
- **Materials:** `setMaterialEmissionColor`, the `Emission` and `Reflective` texture channels (a cube texture from `createTextureCubeRGBA`), and `supportsEmissionAndReflection` to check for them. An older binary leaves both channels alone instead of putting them on the diffuse.
- **`ViroWebGLUnavailableError`,** exported with its `ViroWebGLUnavailableReason`.

### Changed

- **No gaze reticle:** the web points with a mouse or a finger, and the cursor fixed at the centre of the view only covered the scene.
- **A tracked frame with a reason is `Limited`,** as ARKit reports it: excessive motion, too few features or too little light while the pose still comes. The renderer still draws the pose; only the reported state changes, so the reason reaches the app.

### Fixed

- **`create()` says when WebGL2 is unavailable.** It rejects with a `ViroWebGLUnavailableError` whose `reason` is `"unsupported"` when the browser gives no WebGL2 context, where it used to reject with a bare `RuntimeError: unreachable` from inside virocore. It also rejects with `"context-lost"` for a canvas whose context was lost before the call, where it used to resolve a renderer that never drew and reported `isContextLost` as `false`.
- **Surfaces appear in metres.** The engine no longer reports surfaces or points before its scale is metric; the first surfaces on an iPhone used to be tens of metres across and tens of metres away.
- **Surfaces keep their ids through a tracking loss,** and a box placed after a loss no longer lands metres off: the engine resets its scale with the map and puts the rebuilt map where the old one was.

## 1.3.0

Needs the virocore web build of 3.2.3; it ships in this package. Each new wrapper checks for its export and answers `false`, `0`, `-1` or `null` on an older binary; nothing existing changes shape.

### Added

- **Animation:** `supportsAnimationPause`, whether pause, resume and stop reach declarative animations.
- **Portals:** `setNodeBackgroundSphere`, `setNodeBackgroundCube`, `setNodeBackgroundRotation`, `removeNodeBackground` and `setPortalHandler`.
- **Materials and geometry:** `setGeometryMaterials`, `createGeometrySubmeshes`, `createSphereEx`, `createPolygonEx`, and `setTextureStereoMode`, which takes native's `stereoMode` strings, case-insensitive.
- **Particles and physics:** `configureParticleEmitter`, `setPhysicsForces`, `findCollisionsWithRay`, `findCollisionsWithShape` and `setPhysicsDebugDraw`.
- **Scene and nodes:** `setPostProcessEffects`, `setNodeRotationPivot`, `setNodeScalePivot` and `setNodeHighAccuracyEvents`.
- **ViroController:** `setControllerEventHandlers` registers one owner's scene-wide handlers; the latest owner gets the events.
- **AR planes:** `ArPlaneAnchor.polygon`, a plane's boundary when a recording or virtual feed supplies one. The live tracker does not.

### Changed

- **A mouse over the canvas moves the hover;** leaving the canvas hands it back to the screen-centre gaze. Touch and pen never hover.
- **A tap on empty space reports `[]` as its position,** as native does, instead of `[0, 0, 0]`. Binaries without the new position count keep the three numbers.

### Fixed

- **Android AR runs at 20 to 24 fps instead of 14 on a Pixel 6 Pro.** The tracker's copy of each frame went through a `willReadFrequently` canvas, about 35 ms a frame; where `VideoFrame` exists and its luma plane is upright, the session copies that plane instead (under 1 ms). Safari and browsers without `VideoFrame` keep the canvas copy.
- **AR hit tests use the cropped camera view** that virocore 3.2.3 draws, so taps land where content is.

## 1.2.0

Needs the virocore web build of 3.2.2 (styled text, material effects, two-finger gestures, node reads); it ships in this package, with the 11 Roboto faces styled text draws in.

### Added

- **Styled text:** `ViroSceneApi.createStyledText` takes a family list, weight, italic, extrusion depth and an outline or drop shadow, and `ViroWebRenderer.loadTextFace` fetches the Roboto face a weight or italic needs from beside the wasm. The 11 faces ship as `wasm/Roboto-*.ttf`; `viro-web.data` is unchanged. On an older binary `createStyledText` draws plain text.
- **Material alpha, bloom threshold, colour write mask and chroma key:** `ViroSceneApi.setMaterialAlpha`, `setMaterialBloomThreshold`, `setMaterialColorWriteMask` (`ViroColorWriteMask` bits) and `setMaterialChromaKey`. On an older binary they do nothing and `supportsMaterialEffects` is false.
- **Pinch, rotate and fuse:** two touch pointers on the canvas become a pinch and a rotate on the node under their midpoint, as on iOS and Android (`ViroNodeEventHandlers.onPinch`, `onRotate`, and `onFuse` for the screen-centre gaze, with `ViroSceneApi.setNodeTimeToFuse`). They start on the first two-finger move; the first finger's press is cancelled without a click.
- **Node reads:** `ViroSceneApi.getNodeWorldTransform` and `getNodeBoundingBox`, decomposed as native's `getTransformAsync` and `getBoundingBoxAsync` are. `supportsGestures` is false on an older binary.
- **Context loss:** `ViroWebRenderer.isContextLost` and `addContextListener`. After a restore, dispose the renderer and create a new one on the same canvas.

### Fixed

- **The canvas is opaque, as a native view is.** Empty space showed the page behind the canvas; it now shows the scene's clear colour (black).
- **`dispose()` stops the render loop.** A disposed renderer kept drawing, so every remount added another loop.
- **`pointercancel` no longer completes a click.** It was sent as a release and could click the pressed node.

## 1.1.1

Needs the virocore web build of 3.1.1; it ships in this package.

### Fixed

- **Metal surfaces look metallic without an environment map,** an occlusion map on `TEXCOORD_1` samples that set, glTF `normalTexture.scale` and `occlusionTexture.strength` apply, and mirrored nodes draw their faces (virocore 3.1.1's web build).

## 1.1.0

Needs the virocore web build of 3.1.0 and tinyvio's `setFusedUp`; both ship in this package.

### Fixed

- **Web AR content stays in the room on iPhone (`arSession.ts`).** It swung around when the phone turned and stuck to the screen when tracking dropped. Four causes, each measured on device:
  - WebKit fills `rotationRate`'s alpha, beta and gamma with the sensor's X, Y and Z rates, not in the spec's order; read the spec's way, pitch and yaw landed on each other's axes.
  - tinyvio was told the camera and the IMU share axes. For a rear camera in portrait they differ on two, and the gyro prediction pushed features the wrong way.
  - iOS reports `accelerationIncludingGravity` with the opposite sign to the spec. The old single-axis flip was a reflection, not a rotation.
  - With tracking lost the renderer held the last pose, so the content rode along with the screen.

- **Vertex colours show.** The engine's web shaders now multiply the vertex colour, as the native ones do (virocore 3.1.0's web build).

- **Skinned GLBs draw.** The vertex shader took bone indices as signed integers while glTF's 8- and 16-bit joints are bound unsigned, and WebGL refused every draw of a skinned mesh (virocore 3.1.0's web build).

- **More of glTF loads and draws (virocore 3.1.0's web build).** `KHR_texture_transform`, `KHR_node_visibility` and `KHR_animation_pointer`, textures on `TEXCOORD_1` and later sets, emissive textures and 8-bit index buffers. Opaque materials were see-through where their texture's alpha was low, characters whose rig animates a node above each joint stood in their bind pose, a file with animation pointers failed to load at all, and emission never showed on physically based materials.

### Added

- **`hideContentWhenLost`** (default true). After a quarter second without a pose the scene's content is hidden, and it comes back with the first fresh pose; the camera feed keeps drawing. `false` keeps the old behaviour.
- **The fused up vector from `deviceorientation`** goes to tinyvio through `setFusedUp` when the engine has it, which keeps the floor level while tracking is down to rotation only.
- `requestDeviceMotionPermission` also asks for orientation permission, in the same tap.

## 1.0.1

Needs the virocore web build from the same change: the new renderer calls are
absent from 1.0.0's binary, and each falls back to the old path when missing.

### Fixed

- **A runtime abort is reported.** `ViroWebRendererOptions.onAbort`, `renderer.addAbortListener()` and `renderer.abortedWith`. An abort — out of memory past the heap's ceiling, most often — is terminal, and it used to surface only as a rejection a model load caught, so nothing reached a host's error tracking. Model loads in flight settle as failed.
- **Model files are removed from the virtual FS once loaded.** MEMFS holds every file in JS memory until unlinked, so each model stayed resident for the life of the page.
- **The camera feed is drawn from the stream, not the tracker's buffer.** The stream is requested at `feedWidth`/`feedHeight` (default 1280x960) and uploaded to a source texture straight from the `<video>`; the tracker gets a downscaled copy at `captureWidth` along the stream's aspect. No readback, no per-frame texture. Older renderers keep the RGBA path.
- **Relocalising frames keep their rotation.** tinyvio's `poseConfidence` now decides the renderer's state: Full or PositionNoScale is Normal, RotationOnly is Limited (rotation applied, position held), None holds the last pose. An engine without it is drawn only while Running.
- **The pose is smoothed** with a One Euro filter before `arSetPose` (`poseSmoothing`, or `false` for the raw solve). tinyvio does not filter, and the raw pose shook content visibly while tracking was healthy.
- **`onStatus` is debounced** out of Normal (15 frames) and back at once, and carries the frame's `confidence` and `reason`. `reason === NoGravity` that persists means no motion events are arriving.
- **The default asset paths keep their trailing slash under Vite.** Vite rewrites `new URL("../slam/", import.meta.url)` at dev time to the directory without its `/`, so the tracker asked for `.../slamtinyvio-slam.wasm` and AR aborted ("both async and sync fetching of the wasm failed"). The renderer's `../wasm/` base had the same pattern. Both bases now end in `/`.
- **An engine loaded through `loadSlam` finds its own `.wasm`.** The session pointed every engine at this package's `slam/` copy, including one a host loaded from its own script, which then fetched a file that was not there. With a custom `loadSlam` and no `slamBaseUrl`, the engine resolves the `.wasm` next to its script.
- Playback reports untracked frames as Unavailable, so they hold the last tracked pose as the live path does.

### Added

- `PoseConfidence`, `TrackingReason`, `PoseFilter`, `ViroRendererAbortError`; `ViroSceneApi.createSourceTexture` and `updateTextureFromSource`.
- `test/session.test.mjs` in `npm test`, and `npm run test:browser`: taps, the heap, the abort, source textures and dropout holding, in a real Chrome. Against 1.0.0's binary nine of its checks fail.

## 1.0.0

First published release.

WebAssembly + WebGL2 build of the Viro renderer for the web: the compiled
module, the typed scene API (`ViroSceneApi`) the Viro web bridge drives, and
`ViroArSession` for web AR — camera, 6-DoF pose and plane detection through
tinyvio — plus a playback mode that
replays a recorded session instead of tracking a live one.

Everything below happened between the last internal build and this publish, and
is listed because someone tracking the package from inside will otherwise be
surprised by it.

### Fixed before publishing

Three things that would each have made this release wrong.

The binary shipped Helvetica, baked into `viro-web.data` by the preload step and
therefore redistributed with the package. It renders in **Roboto** now, which is
Apache 2.0 and is also what Viro renders text in on Android and Quest — so the
web player agrees with them instead of being a third typeface. The data blob
drops from 2.3 MB to 389 KB.

And the compiled module was older than the API declared over it: eleven
bindings — the physics and light-shadow calls, the particle and collision ones —
existed in `types.ts` and in no build. Every one of them would have been
`undefined` at runtime. Rebuilt from virocore; the package's own test now
checks all 126, and that the preloaded font is one this package may ship.

And the glue module could not be bundled by Metro. `loadViroWebModule` reached
it through a variable specifier, which Metro refuses at build time, and the
`webpackIgnore` comment that was there to excuse it is stripped by
`babel-preset-expo` before Metro's dependency collector runs. So an Expo web app
did not fail at runtime against this package, it failed to build at all. The
import goes through an indirection now, which no bundler parses. That
indirection needs `unsafe-eval`, so a page under a strict CSP should pass
`importGlue` instead.

### Added

- **The tracking engine ships with the package.** Web AR needed a second WASM
  module that every consumer had to obtain and host themselves, from a
  repository most of them could not open. tinyvio is now bundled under `slam/`
  (260 KB of WASM plus 41 KB of glue) and `ViroArSession` loads it on `start()`
  with no configuration. `loadSlam` becomes optional; `slamBaseUrl` is there for
  bundlers that move the files.

- **`intrinsicsSize` on the live path.** A calibration is measured at the
  sensor's full resolution and `getUserMedia` hands over something far smaller,
  so the measured focal has to be scaled onto the delivered frame — 1920×1440
  against a 640×480 capture is a focal three times too long, which misplaces
  content and reads as a tracking fault rather than a unit mismatch. The
  playback path already did this; the live path took the numbers as-is.

### Fixed

- **`hitTest` unprojected through the wrong frustum.** It assumed a fixed
  60-degree vertical field of view, which stopped matching the renderer when
  virocore started building its projection from the camera's real intrinsics —
  which `ViroArSession` always supplies. On the default 640×480 capture that
  camera is 55.6 degrees, and the principal point was ignored entirely. The ray
  now comes from the same intrinsics, off-axis and aspect-widened exactly as
  `VROARCameraWeb::getProjection` does it.

  Worth knowing where the old error landed: scaling a ray's x and y by the same
  factor does not move where it crosses a horizontal plane laterally, so a tap
  on the floor still put the object under the finger. It went into depth
  instead — about 0.18 m at 2.2 m. Right direction, wrong distance.

- **`session.start()` resolved after failing.** On the live path a denied
  camera called `onError` and then resolved, so `await session.start()`
  continued as though a session existed. It now rejects, as the playback path
  already did.

- **`renderPlaybackFrame` could hang forever.** It waited for a `seeked` that
  never comes when the video is already at that timestamp — a repeated frame
  time, or a caller re-rendering the frame it just rendered — and had no path
  out of a decode error either.

- **A superseded `loadModel` promise never settled.** A second load on the same
  node replaced the first resolver and orphaned it; the native callback carries
  only the node handle, so it could never arrive for the load that was replaced.

### Changed

- **`dispose()`** now settles in-flight model loads as failed and clears its
  handler maps. It still cannot stop the WASM main loop — that is a C API
  limitation, and it is documented rather than implied.

### Documentation

- The AR docs described `slam-wasm`, a predecessor engine, including an ESM
  build and an `@reactvision/slam-web` npm package that do not exist. tinyvio's
  engine is a classic `<script>` exposing a `SlamModule` global, built from
  `scripts/build_slam_wasm.sh`, and the README now says how to get it. Some of
  this was shipping inside the published `.d.ts`.
- The knobs that do nothing now say so: five of the eight `SlamTuning` fields
  and all four `SlamIntrinsics` distortion coefficients are accepted and ignored
  by tinyvio.
- `onStatus`'s `Normal` does not mean the world is metric, and
  `ArPlaneAnchor.width`/`height` are a bounding box over a polygon. Both are now
  stated where a caller will read them.

### Packaging

- `LICENSE` and `THIRD-PARTY-LICENSES.md` ship. The package declared MIT while
  carrying statically linked libjpeg, FreeType, Bullet, protobuf-lite, zlib and
  SDL2, none of them credited.
- `prepublishOnly` re-copies the WASM and runs the tests. `wasm/` is
  git-ignored, so a publish from a clean clone would otherwise have shipped a
  package with no renderer in it and no error.
- `publishConfig.access` is `public`; the repository URL is HTTPS; `engines`,
  `author`, `homepage` and `bugs` are filled in.
- There are tests now: a `hitTest` round trip, and a tarball check that the
  public exports load and that every binding `types.ts` declares exists in the
  shipped binary.
