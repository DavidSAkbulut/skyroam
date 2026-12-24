# Model tools

Turn Sketchfab `.glb` downloads into SkyRoam models with [glTF-Transform](https://gltf-transform.dev/).

```
npm i @gltf-transform/core@4 @gltf-transform/extensions@4 @gltf-transform/functions@4 draco3dgltf meshoptimizer sharp
```

1. Put the downloads in `src/` (named as in `models.json`) and add an entry: `fwd` is the axis the nose points along in the download (`+z`, `-z`, `+x`, `-x`, or `pca: true` for a model turned at an odd angle), `len` the real length in metres, `ratio` how much of the mesh to keep.
2. `node normalize.mjs models.json [name,...]` writes `out/<name>.glb`: metres, +Y up, nose +Z, nose tip at z = 0, centred on x = 0, wheels on y = 0. Skinned models are baked, transmission glass becomes plain see-through glass, textures become WebP, meshes are Draco-compressed.
3. `node cut.mjs out/<name>.glb out/cockpits/<name>.glb xmin xmax ymin ymax zmin zmax` keeps the triangles inside a box around the cockpit and drops the glass, for the 3D cockpit.
4. Landing gear: `node gear.mjs out/<name>.glb out/<name>.glb "x0,x1,z0,z1,top;m..."` moves the legs and wheels inside the given boxes (from `lowclusters.mjs`-style underside checks; a leading `m` mirrors a box) into a `skyroam_gear` node that the game folds. Models drawn gear-up get `gear: false` instead.
5. Propellers: `node prop.mjs in.glb out.glb "x,y,zBack,zFront,rMin,R;m..."` replaces still blades around each hub with a see-through spinning disc.
6. A second skin under the paint flickers: `node strip.mjs in.glb out.glb MATERIAL` drops it before step 2 (`plane2` is the Eclipse download without `carpaint`).
7. Paint: `node paint.mjs in.glb out.glb "NAME:metallic,roughness,brightness;..."` for downloads with mirror-smooth or pure white paint (used for the 737, 777, A380 and Eclipse).
8. `python unlogo.py plane_a340.glb plane_a340c.glb` paints the sponsor logos and the lettering out of the A380 download before step 2.
9. Copy the files to `models/` and `models/cockpits/`, find the pilot's eye point and add `model: { url, fit: true, gearTop, eye, cockpit }` to the fleet entry (see the main README). Add the attribution and the live display quads (`DISPLAYS`) to `js/models3d.js`, and the credit to the README.

`su57fromf18.mjs` builds the Su-57 cockpit from the F/A-18C one: canopy bow removed, panels tinted, round HUD added.

`fleet_tr_paint.py` and `fleet_tr.py` build the Vecihi K-VI, Nu.D.36, Hürkuş, Bayraktar TB2 and Akıncı from nothing in Blender, after public photos (usage at the top of the files).
