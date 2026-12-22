# Scree

**[See it live](https://goransalzmann.github.io/scree/)**

A showcase page for a fictional 3D voxel engine toolkit. The product is made up, but the demo isn't: the page is a real voxel renderer and simulation running live behind the text.

There are no libraries, no build step and no video. The landscape has no triangles either. Every pixel is a ray walking through a 320 × 112 × 320 grid of blocks.

## Run it locally

Serve the folder with any static file server, for example:

```bash
python3 -m http.server 8000
```

Then open http://localhost:8000.

You need a browser with WebGL2 and float render targets, which means most current desktop browsers with graphics acceleration turned on. Without them, the page keeps its text and explains what's missing. The only outside request is for two typefaces from Google Fonts.

## What's on the page

| Chapter | What you can do |
|---|---|
| Break | Click to blast holes. Anything left unsupported falls and turns to rubble. |
| Inspect | Drag a divider to compare the finished picture with a single render pass. |
| Generate | Regrow the island with a new seed, relief, terraces, forest and biome (Maple, Salt, Ash or Thaw). |
| Pour | Fill a quarry with sand, water or lava. |
| Light | Drag the sun through the day, and switch light sources on and off. |
| Fly | Take the camera anywhere, with every tool. |

Below those are the made-up toolkit, a live breakdown of what each frame costs, and a quick start.

### Flying controls

| Input | Action |
|---|---|
| W A S D or arrow keys | Move |
| Q / E | Down / up |
| Shift | Move faster |
| Drag | Look around |
| Click | Use the current tool |
| 1 to 6 | Blast, Stone, Sand, Water, Lava, Lantern |
| Esc | Stop flying |

## How a frame is drawn

1. **Light grid.** Bounce light and sun visibility are gathered into a 160 × 56 × 160 grid and averaged over time. Once nothing has changed for a few seconds, only a small part is refreshed each frame.
2. **Haze.** Fog and light shafts go into a small, low-resolution volume.
3. **Ray march.** One ray per pixel finds the surface, with further rays for shadows and water reflections. Rays jump across empty space using a table of 4 × 4 × 4 bricks.
4. **Debris and leaves.** Loose tumbling pieces are the only things drawn as ordinary cubes.
5. **Temporal resolve.** Each frame is blended with earlier ones to smooth edges and noise.
6. **Bloom and lens.** Glow, focus blur and tone.

If frames run long, the renderer steps down resolution, focus blur and reflections, then steps back up when there's room.

## Files

| File | Contents |
|---|---|
| `index.html`, `style.css` | The page and its styling |
| `page.js` | Chapters, camera path, controls, flying and the status bar |
| `world.js` | World generation, lamp light and the empty-space table |
| `engine.js` | The WebGL2 renderer and the editable world |
| `shaders.js` | The shader code |
| `sim.js` | Blasts, falling pieces, debris, sand, water and lava |

## License

[MIT](LICENSE)
