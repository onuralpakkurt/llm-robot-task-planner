# three.js (vendored)

Files copied unchanged from the official three.js package, version **0.170.0** (r170),
https://github.com/mrdoob/three.js (MIT licence, see `LICENSE`):

- `three.module.min.js` from `build/`
- `OrbitControls.js` from `examples/jsm/controls/`
- `CSS2DRenderer.js` from `examples/jsm/renderers/`
- `RoomEnvironment.js` from `examples/jsm/environments/`
- `RoundedBoxGeometry.js` from `examples/jsm/geometries/`
- `postprocessing/` (Pass, GTAOPass, OutputPass), `shaders/` (GTAOShader,
  PoissonDenoiseShader, CopyShader, OutputShader), `math/SimplexNoise.js` and `utils/BufferGeometryUtils.js`, from the same
  folders under `examples/jsm/`

They are kept in the repository so the demo runs without internet. To update, replace the files with the
same paths from a newer release and change the version above.
