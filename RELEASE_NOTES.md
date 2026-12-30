# Release Notes

## Unreleased

**Models with Draco compressed meshes load, a chroma key's range can be set, and textures on spheres are no longer mirrored.**

### Added

- **Models with Draco compressed meshes load** (`KHR_draco_mesh_compression`). The decoder is in the renderer, 50 KB more gzipped, with no separate file to serve.
- **`setMaterialChromaKeyRange`** sets how much a chroma key removes and how soft its edge is.

### Fixed

- **A texture on a sphere that faces outward is no longer mirrored** (`createSphere`, `createSphereEx`).

### Check when upgrading

- **Copy the whole `wasm/` folder** again.
- **If you mirrored a picture to make up for the sphere, stop.** To look at a texture from inside a sphere, create it with `facesOutward` false. 360 backgrounds look the same.

## 1.5.2

**A geometry whose vertices change keeps bounds that fit them.** Built on virocore 3.6.0's web build.

### Fixed

- **New vertices clear a geometry's cached bounds,** so a geometry built empty and filled later, or one whose vertices change, is no longer culled or hit-tested against its old box.

### Check when upgrading

- **Copy the whole `wasm/` folder** again.

## 1.5.1

**Shader overrides can stop at a node's own geometry, and a shader that fails to compile no longer takes the page down.** Built on virocore 3.5.1's web build.

### Changed

- **`ViroSceneApi.setShaderOverrides()` and `applyShaderOverride()` take a `recursive` flag.** True, the default, reaches the whole subtree as before; false reaches only the node's own geometry, as the native `shaderOverrides` prop does on every component but `Viro3DObject`.

### Fixed

- **A shader that fails to compile is skipped and logged** (usually a bad shader modifier); it used to abort the whole page. The failure is remembered, so the shader is not compiled again every frame.

### Check when upgrading

- **Copy the whole `wasm/` folder** again: the bindings take the new argument.

## 1.5.0

**Web AR at 60 fps on a Pixel 6 Pro and an iPhone 15 Pro: the camera feed goes to the GPU as planes, each camera frame is tracked once, and the tracker runs in half the time. Shader overrides can now be cleared.**

### Added

- **`maxFrameRate`** on `ViroArSession` and **`ViroSceneApi.setMaxFrameRate()`**.
- **`maxPixelRatio`** on `ViroWebRenderer.create()` and `resize()`.
- **`ViroSceneApi.setShaderOverrides()`:** sets a node's whole override list at once, re-reads its materials each call, and `[]` puts them back.

### Changed

- **Camera feed from planes** on Android and Safari, converted and turned on the GPU, instead of a browser copy (about 30 ms a frame on a Pixel 6 Pro) or a canvas copy (13 to 14 ms on an iPhone 15 Pro).
- **Each camera frame is tracked once,** on the VideoFrame and canvas paths.
- **The engine scales the luma plane** (3.7 to 0.8 ms a frame).
- **tinyvio engine:** a pass in half the time with the same output; the forward-backward check now runs on the web; the parallax list no longer grows all session; relocalisation stops once the map has been out of view for 30 frames.

| Device | Before | After |
|---|---|---|
| Pixel 6 Pro, Chrome | 50–53 fps, 6–10 dropped | 60 fps, none dropped |
| iPhone 15 Pro, Safari 27.2 (still / moving) | 38 / 36 fps | 60 / 60 fps |

### Check when upgrading

- **Copy the whole `wasm/` and `slam/` folders** again: both binaries are new.

## 1.4.1

Fixes, on virocore 3.4.0's web build: a frame that throws is reported as an abort instead of freezing the canvas in silence, the loaders build with Vite and similar bundlers without warnings, and a physics box inferred from a scaled node keeps a solid core. Works with `@reactvision/react-viro` 3.3.0 and 3.4.0.

### Fixed

- **A frame that throws is reported as an abort.** `onAbort`, `addAbortListener()` and `abortedWith` fire with the error as `reason` and `cause`, and model loads in flight settle as failed.
- **The WASM and tracking loaders** resolve their directories at runtime, so bundlers stop warning about `../wasm/`.
- **Physics (from virocore 3.4.0):** a box inferred from a scaled node keeps a solid core, and bodies are no longer added and removed twice ("Attempted to add the same physics body twice").

### Check when upgrading

- **Copy the whole `wasm/` folder** again: the binary is new.

## 1.4.0

Web AR in the right place and with more to read: surfaces come out in metres and keep their ids through a tracking loss, and the tracker's point cloud, feature-point hits and each surface's polygon reach the app. Cameras take a field of view, materials take emission and reflection, `create()` says when the browser has no usable WebGL2, and the gaze reticle is gone. Built on virocore 3.3.0's web build and the tinyvio engine of the same date, both in this package; what `@reactvision/react-viro` 3.3.0's web components need.

### Added

- **AR point cloud:** `pointCloud`, `onPointCloudUpdated`, `setPointCloudEnabled` and `getPointCloud`, in metres with stable ids; `arDisplayPointCloud` draws it.
- **AR hit tests** return the feature point nearest the ray (`kind: "featurePoint"`); plane hits carry `kind: "plane"`.
- **AR planes** from the live tracker carry `polygon`.
- **Cameras:** `setCameraFieldOfView`. **Materials:** `setMaterialEmissionColor` and the `Emission` and `Reflective` texture channels.

### Changed

- **A tracked frame with a reason is `Limited`,** as ARKit reports it, so the reason reaches the app.
- **No gaze reticle.**

### Fixed

- **Surfaces appear in metres,** and **keep their ids through a tracking loss.** The first surfaces on an iPhone used to be tens of metres across and away, and a box placed after a loss landed metres off.
- **`create()` rejects with `ViroWebGLUnavailableError`** (`"unsupported"` or `"context-lost"`) instead of a bare `RuntimeError: unreachable`, or a renderer that never drew.

### Check when upgrading

- **Copy the whole `wasm/` and `slam/` folders** again: both binaries are new, and older viro releases keep working with them.

## 1.3.0

Bindings for virocore 3.2.3's web build: portal backgrounds and events, per-face materials, full particle settings, physics queries and held forces, post-process effects, node pivots, mouse hover and scene-wide controller events. Web AR crops the camera feed instead of stretching it and runs faster on Android. What viro's web components need for the parity work in `@reactvision/react-viro` 3.2.3.

### Added

- **Portals:** per-portal backgrounds and enter/exit events.
- **Materials and geometry:** one material per face or submesh, sphere segments and facing, polygon holes and UVs, texture stereo mode.
- **Particles and physics:** every native emitter setting, held force and torque, ray and shape collision queries, collider debug drawing.
- **Scene and nodes:** post-process effects, rotation and scale pivots, high-accuracy events, scene-wide `ViroController` handlers, and pause, resume and stop for declarative animations.
- **AR:** `ArPlaneAnchor.polygon` from recordings and virtual feeds.

### Changed

- **The mouse hovers,** and **a tap on empty space reports `[]`** as its position, as native does.

### Fixed

- **Web AR on Android** reads camera frames through `VideoFrame`: a Pixel 6 Pro goes from 14 to 20–24 fps.
- **The camera feed is cropped, not stretched,** and hit tests use the same crop.
- **A .gltf with external files** fails that one model instead of aborting the wasm, and **portals keep drawing** after the camera walks through.

### Check when upgrading

- **Copy the whole `wasm/` folder** again: the binary is new, and older viro releases keep working with it.

## 1.2.0

Styled text, material effects, pinch, rotate and fuse, node transform and bounding box reads, and recovery from a lost WebGL context: what viro's web components need to match native in `@reactvision/react-viro` 3.2.2.

### Added

- **Styled text:** `createStyledText` with a family list, weight, italic, extrusion and an outline or drop shadow; `loadTextFace` fetches the Roboto face a weight or italic needs, once per page.
- **Material effects:** `setMaterialAlpha`, `setMaterialBloomThreshold`, `setMaterialColorWriteMask` and `setMaterialChromaKey`.
- **Pinch, rotate and fuse** on the node under two fingers, and `setNodeTimeToFuse`.
- **Node reads:** `getNodeWorldTransform` and `getNodeBoundingBox`, in native's shapes.
- **Context loss:** `isContextLost` and `addContextListener`.

### Fixed

- **The canvas is opaque,** as a native view is.
- **`dispose()` stops the render loop,** so a remount no longer adds a loop.
- **`pointercancel` no longer completes a click.**

### Check when upgrading

- **Copy the whole `wasm/` folder:** it now carries the 11 Roboto faces beside `viro-web.wasm`, fetched when a text asks for a weight or italic.

## 1.1.0

Web AR on iPhone: content stays where it was placed when you turn the phone, and hides instead of riding along on the screen while tracking is lost. The compiled renderer is virocore 3.1.0, and the tracker is tinyvio with `setFusedUp`.

### Fixed

- **Web AR content stays in the room on iPhone.** The gyro is read in WebKit's axis order, the camera-from-device rotation given to tinyvio is the physical one for a rear camera, and the accelerometer sign follows iOS. Before, content swung around when the phone turned in place.

- **Vertex colours show.** The engine's web shaders now multiply the vertex colour, as the native ones do (virocore 3.1.0's web build).

### Added

- **`hideContentWhenLost`** (default true): the scene's content hides after a quarter second without a pose and returns with the next one; the camera feed keeps drawing.
- **The fused up vector** from `deviceorientation` reaches tinyvio, which keeps the floor level while tracking is limited to rotation.

### Known limits

- The camera-from-device rotation is fixed when the session starts; rotating to landscape mid-session is not handled.
- Android Chrome reads the gyro in the spec's order, which is what Chrome implements.

## 1.0.1

Fixes found running the web player against real scenes. The compiled renderer in this release is virocore 3.0.2; the new calls fall back to the old path on an older binary, but the heap, tap and dropout fixes live in the binary and need this one.

### Fixed

- **Large models no longer kill the renderer.** The heap was fixed at 256 MB, and a 30 to 40 MB generated GLB crossed it once decoded; `abort("OOM")` is permanent, so every later call failed and the canvas stayed black. The heap now grows to 2 GB, and glTF loads no longer copy the model.
- **An abort is reported.** `onAbort` in the options, `renderer.addAbortListener()` and `renderer.abortedWith`. Model loads in flight settle as failed.
- **Model files leave the virtual FS once loaded,** instead of staying in JS memory for the life of the page.
- **Taps land where they are drawn.** They were mirrored about the horizontal axis.
- **Web AR holds its pose through a dropout** instead of snapping to a default orientation. tinyvio's `poseConfidence` decides the state: RotationOnly applies rotation and holds position, None holds the last pose.
- **The pose is smoothed** with a One Euro filter (`poseSmoothing`, or `false` for the raw solve), and `onStatus` is debounced out of Normal and carries `confidence` and `reason`.
- **The camera feed draws from the stream** at `feedWidth`/`feedHeight` (default 1280x960) through a source texture, with no per-frame readback; the tracker gets a downscaled copy.
- **Web AR starts under Vite.** The tracker's wasm path lost its trailing slash in dev, and an engine loaded through `loadSlam` was pointed at the package's copy instead of its own.
- **Playback reports untracked frames as Unavailable,** so they hold the last tracked pose as the live path does.

### Added

- `PoseConfidence`, `TrackingReason`, `PoseFilter`, `ViroRendererAbortError`; `ViroSceneApi.createSourceTexture` and `updateTextureFromSource`.

## 1.0.0

First published release. The Viro renderer — the same C++ engine ViroReact runs natively on iOS, Android, Apple Vision Pro and Meta Quest — compiled to WebAssembly and drawing through WebGL2.

This package ships the compiled module, its Emscripten glue, and a typed loader, scene API and AR session on top. It is what [ViroReact](https://github.com/ReactVision/viro) renders through on the web: install it alongside `@reactvision/react-viro` and the web navigators pick it up. You can also drive it directly.

### Web AR is included

Pose tracking and plane detection come from tinyvio, ReactVision's own visual-inertial tracker, and it ships **inside this package** — 260 KB of WASM under `slam/`, loaded by `ViroArSession.start()` with no configuration. There is no second module to obtain or host.

`ViroArSession` captures the camera and IMU, feeds the tracker, converts the pose from the tracker's Z-up/OpenCV frame into the renderer's Y-up/GL frame, and injects it. A playback mode replays a recorded session instead of tracking a live one.

### Requirements

| | |
|---|---|
| Browsers | Chrome, Edge, Safari (iOS + macOS), Firefox |
| 3D scenes | WebGL2, and nothing else |
| AR | additionally HTTPS and a device with an IMU — camera and DeviceMotion are both gated on a secure context |
| Threading | single-threaded: `SharedArrayBuffer` and COOP/COEP headers are **not** required |
| Modules | ESM only. There is no CommonJS build; `require()` will not work |

The module is three files — `viro-web.js`, `viro-web.wasm` and `viro-web.data` — and all three must be reachable at runtime. Bundler recipes are in the README.

### Text renders in Roboto

Preloaded into `viro-web.data` and redistributed under Apache 2.0. It is the same face Viro renders text in on Android and Quest, so the three agree; iOS uses the system font.

### Known limits

- `dispose()` settles in-flight model loads and clears its handler maps, but it cannot stop the WASM main loop. That is a limitation of the C API, and it is documented rather than implied.
- Five of the eight `SlamTuning` fields and all four `SlamIntrinsics` distortion coefficients are accepted and ignored by the tracker.
- `onStatus`'s `Normal` does not mean the world is metric, and `ArPlaneAnchor.width` / `height` are a bounding box over a polygon, not the polygon itself.
- The glue module is reached through an indirection so that bundlers can parse it, and that indirection needs `unsafe-eval`. A page under a strict CSP should pass `importGlue` instead.

### Licensing

MIT, and so is the bundled tracker. The binaries statically link libjpeg, FreeType, Bullet, protobuf-lite, zlib, SDL2 and the Emscripten runtime — all permissive, all credited in [`THIRD-PARTY-LICENSES.md`](./THIRD-PARTY-LICENSES.md). If you copy the binaries to a CDN, that file is the notice to keep with them.

---

The full engineering detail for this release, including what was fixed between the last internal build and this publish, is in [`CHANGELOG.md`](./CHANGELOG.md).
