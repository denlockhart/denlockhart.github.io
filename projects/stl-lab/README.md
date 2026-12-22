# STL Lab

Browser viewer and downloads for printable STL models.

## Models

| File | Description |
|------|-------------|
| `models/dwarf-warrior.stl` | Detailed dwarf warrior (~40 mm tall), code-generated |

Regenerate the dwarf:

```bash
node scripts/generate-dwarf-warrior-stl.mjs
```

## Meshy — Horned plate warrior

Original heavy infantry take on a horned, fur-cloaked regiment miniature. Single figure for Image to 3D.

| File | Use |
|------|-----|
| `refs/horned-plate-warrior.jpg` | Grey studio reference: cruel fanged helm, shield raised to the chest in a guard, feet close enough for a 25mm square |
| `refs/horned-plate-warrior-before-guard.jpg` | Previous pass, shield held lower at the side |
| `refs/horned-plate-warrior-before-evil.jpg` | Previous pass, calmer knightly knotwork |
| `refs/horned-plate-warrior-before-25mm.jpg` | Previous pass, wide stride that overhangs a 25mm base |
| `refs/horned-plate-warrior-before-stance.jpg` | Earlier pass, with a fur cloak |
| `refs/horned-plate-warrior-meshy-prompt.txt` | Paste-ready prompt |

**Suggested Meshy settings:** Image to 3D · sculpture / miniature · enable remesh if available · export **STL**. In your slicer, scale so the mini is ~**32 mm** from soles to eye line.

After you download the STL from Meshy, drop it in `models/` (e.g. `horned-plate-warrior.stl`) and we can wire it into the viewer.

## Meshy — Armored knight

Paste-ready prompt for Meshy (Text to 3D or Image to 3D → printable STL):

| File | Use |
|------|-----|
| `refs/armored-knight.jpg` | Current grey studio reference: sharp armor edges and trim, chunky rivets, deep panel lines |
| `refs/armored-knight-edges.jpg` | Same render as the current reference |
| `refs/armored-knight-paint-relief.jpg` | Previous pass, smooth plate faces called out explicitly |
| `refs/armored-knight-before-texture.jpg` | Previous render, smoother and weapons swapped |
| `refs/armored-knight-meshy-prompt.txt` | Bare-headed knight, Conan face and hair, full plate, kite shield forward in guard, oversized sword held low |

**Suggested Meshy settings:** sculpture / miniature · enable remesh if available · export **STL**. In your slicer, scale so the mini is ~**28–32 mm** from soles to eye line (heroic 28mm).

After you download the STL from Meshy, drop it in `models/` (e.g. `armored-knight.stl`) and we can wire it into the viewer.

## Meshy — Broadsword

| File | Use |
|------|-----|
| `refs/broadsword.jpg` | Grey studio broadsword: wide blade, deep fuller, straight crossguard |
| `refs/broadsword-meshy-prompt.txt` | Paste-ready prompt for the sword alone |

## Meshy — Elf Knight

Reference art and a paste-ready prompt for Meshy (Image to 3D → printable STL):

| File | Use |
|------|-----|
| `refs/Elf Knight 1.png` | Final foot knight (cartoon, exaggerated texture) |
| `refs/elf-knight-horse.png` | Same knight riding a warhorse (trot, one hoof up) |
| `refs/elf-knight-horse-v1.png` | Previous — standing horse |
| `refs/elf-knight-dragon.png` | Same knight riding a dragon |
| `refs/elf-foot-knight-meshy-prompt.txt` | Paste as text prompt / style notes (knight) |
| `refs/elf-foot-trooper-meshy-ref.png` | Lesser-status elf (open helm, simpler armor) |
| `refs/elf-foot-trooper-meshy-prompt.txt` | Prompt for the trooper variant |

**Suggested Meshy settings:** Image to 3D · sculpture / miniature · enable remesh if available · export **STL**. In your slicer, scale so the mini is ~**28–32 mm** from soles to eye line (heroic 28mm).

After you download the STL from Meshy, drop it in `models/` (e.g. `elf-foot-knight.stl`) and we can wire it into the viewer.

## Local URL

http://localhost:3000/projects/stl-lab/
