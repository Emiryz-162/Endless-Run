# Sky And Cloud Asset Specs

Use these exact filenames so integration code can load them directly.

## Required (minimum set)

1. `textures/sky_day_equirect.jpg`
- Type: equirectangular sky panorama
- Suggested size: `2048x1024` (or `4096x2048` if still optimized)
- Format: JPG/WebP

2. `textures/cloud_soft_01.png`
- Type: transparent cloud sprite
- Suggested size: `1024x512`
- Format: PNG/WebP with alpha

3. `textures/cloud_soft_02.png`
- Type: transparent cloud sprite
- Suggested size: `1024x512`
- Format: PNG/WebP with alpha

4. `textures/cloud_soft_03.png`
- Type: transparent cloud sprite
- Suggested size: `1024x512`
- Format: PNG/WebP with alpha

## Optional (if you have better quality)

5. `hdri/sky_day_light.hdr`
- Type: HDRI environment map
- Suggested size: `2K`
- Use only if file size is optimized for mobile.

6. `models/cloud_cluster_01.glb`
- Type: low-poly cloud mesh
- Keep under ~5k triangles for mobile.
