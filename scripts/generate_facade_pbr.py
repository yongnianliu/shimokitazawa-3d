#!/usr/bin/env python3
"""Generate crisp 1024x1024 procedural Japanese architectural PBR texture suites
(BaseColor, Sobel Normal, Roughness, Emissive) for Shimokitazawa PLATEAU LOD2 buildings,
ground-floor shopfronts, roofs, and rain-slicked wet asphalt roads.

Each facade atlas covers 12.8m x 12.8m (4 bays x 4 floors, ~80 px/meter = ~25x sharper
than raw PLATEAU oblique aerial photos).
"""

import math
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageFont

OUT_DIR = Path("/Users/yongnianliu/.gemini/antigravity/scratch/shimokitazawa-3d/raw/plateau_2025/textures")
OUT_DIR.mkdir(parents=True, exist_ok=True)


def value_noise_2d(h, w, scale, seed=0):
    rng = np.random.default_rng(seed)
    gh = max(2, h // scale + 2)
    gw = max(2, w // scale + 2)
    grid = rng.random((gh, gw), dtype=np.float32)
    # Seamless tile wrap
    grid[-1, :] = grid[0, :]
    grid[:, -1] = grid[:, 0]
    img = Image.fromarray((grid * 255).astype(np.uint8)).resize((w, h), Image.Resampling.BILINEAR)
    return np.asarray(img, dtype=np.float32) / 255.0


def fbm_tile(h, w, base_scale=64, octaves=4, seed=0):
    acc = np.zeros((h, w), dtype=np.float32)
    amp = 0.5
    norm = 0.0
    s = base_scale
    for o in range(octaves):
        acc += amp * value_noise_2d(h, w, max(2, s), seed + o * 37)
        norm += amp
        amp *= 0.5
        s //= 2
    return acc / norm


def height_to_normal(height: np.ndarray, strength: float = 3.2) -> np.ndarray:
    """Convert seamless scalar heightfield [0..1] to OpenGL tangent-space Normal map RGB [0..255]."""
    gx = (np.roll(height, -1, axis=1) - np.roll(height, 1, axis=1)) * 0.5 * strength
    gy = (np.roll(height, -1, axis=0) - np.roll(height, 1, axis=0)) * 0.5 * strength
    nx = -gx
    ny = gy  # OpenGL +Y up
    nz = np.ones_like(height)
    inv_len = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz + 1e-8)
    rgb = np.stack([(nx * inv_len * 0.5 + 0.5), (ny * inv_len * 0.5 + 0.5), (nz * inv_len * 0.5 + 0.5)], axis=-1)
    return np.clip(rgb * 255.0, 0, 255).astype(np.uint8)


def save_rgb(arr_f32_or_u8, path: Path):
    if arr_f32_or_u8.dtype != np.uint8:
        arr = np.clip(arr_f32_or_u8 * 255.0, 0, 255).astype(np.uint8)
    else:
        arr = arr_f32_or_u8
    Image.fromarray(arr, mode="RGB").save(path, format="PNG")


def save_gray(arr_f32, path: Path):
    arr = np.clip(arr_f32 * 255.0, 0, 255).astype(np.uint8)
    Image.fromarray(arr, mode="L").save(path, format="PNG")


def draw_facade_windows(albedo, height, rough, emis, style, seed=10):
    """Stamp crisp 4x4 grid of Japanese windows (frames, mullions, recessed sills, reflective glass,
    interior blinds, and warm dusk lit rooms) onto a 1024x1024 facade atlas.
    """
    H, W = height.shape
    rng = np.random.default_rng(seed)
    n_floors = 4
    n_bays = 4
    fh = H // n_floors  # 256 px per floor (3.2m)
    bw = W // n_bays    # 256 px per bay (3.2m)

    for fl in range(n_floors):
        y0 = fl * fh
        # Floor spandrel / slab line
        albedo[y0 : y0 + 10, :] *= 0.86
        height[y0 : y0 + 10, :] -= 0.08
        # Subtle rain streak darkening right beneath floor cornice
        for dy in range(10, 28):
            k = 1.0 - 0.07 * (1.0 - (dy - 10) / 18.0)
            albedo[y0 + dy, :] *= k

        if style == "mansion":
            # Continuous horizontal concrete balcony slab + railing band across the entire floor!
            bal_top = y0 + 132
            bal_bot = y0 + 236
            slab_bot = y0 + 256
            # Recessed dark balcony corridor behind railing
            albedo[y0 + 30 : bal_bot, :] *= 0.52
            height[y0 + 30 : bal_bot, :] -= 0.35

            # Sliding glass doors inside each bay
            for bay in range(n_bays):
                bx0 = bay * bw
                wx0, wx1 = bx0 + 34, bx0 + bw - 34
                wy0, wy1 = y0 + 44, bal_bot - 6
                # Frame
                albedo[wy0:wy1, wx0:wx1] = (0.14, 0.15, 0.17)
                height[wy0:wy1, wx0:wx1] = 0.25
                # Glass pane
                gx0, gx1 = wx0 + 8, wx1 - 8
                gy0, gy1 = wy0 + 8, wy1 - 6
                lit = rng.random() < 0.36
                if lit:
                    warm = rng.choice([0, 1, 2])
                    col = [(1.0, 0.78, 0.44), (1.0, 0.86, 0.62), (0.95, 0.68, 0.36)][warm]
                    grad = np.linspace(1.0, 0.55, gy1 - gy0, dtype=np.float32)[:, None, None]
                    albedo[gy0:gy1, gx0:gx1] = np.array(col) * 0.85 * grad
                    emis[gy0:gy1, gx0:gx1] = np.array(col) * (0.75 + 0.45 * rng.random()) * grad
                    rough[gy0:gy1, gx0:gx1] = 0.12
                else:
                    albedo[gy0:gy1, gx0:gx1] = (0.11, 0.13, 0.18)
                    rough[gy0:gy1, gx0:gx1] = 0.06
                height[gy0:gy1, gx0:gx1] = 0.12
                # Center vertical sliding door mullion
                mx = (gx0 + gx1) // 2
                albedo[wy0:wy1, mx - 3 : mx + 3] = (0.15, 0.16, 0.18)
                emis[wy0:wy1, mx - 3 : mx + 3] = 0.0
                rough[wy0:wy1, mx - 3 : mx + 3] = 0.45

            # Balcony concrete parapet wall + dark top metal handrail
            albedo[bal_top + 18 : slab_bot, :] = (0.76, 0.75, 0.73)
            rough[bal_top + 18 : slab_bot, :] = 0.76
            height[bal_top + 18 : slab_bot, :] = 0.88
            emis[bal_top + 18 : slab_bot, :] = 0.0
            # Top metal rail + frosted shadow slit
            albedo[bal_top : bal_top + 7, :] = (0.20, 0.21, 0.24)
            rough[bal_top : bal_top + 7, :] = 0.32
            height[bal_top : bal_top + 7, :] = 0.94
            # Slab underside shadow line
            albedo[slab_bot - 14 : slab_bot, :] *= 0.65
            height[slab_bot - 14 : slab_bot, :] = 0.55
            # Vertical partition fins between bays
            for bay in range(n_bays):
                px = bay * bw
                albedo[y0 + 10 : slab_bot, px : px + 14] = (0.70, 0.69, 0.67)
                height[y0 + 10 : slab_bot, px : px + 14] = 0.86
                emis[y0 + 10 : slab_bot, px : px + 14] = 0.0
            continue

        # Standard commercial / residential Japanese windows
        for bay in range(n_bays):
            bx0 = bay * bw
            if style == "concrete":
                wx0, wx1 = bx0 + 18, bx0 + bw - 18
                wy0, wy1 = y0 + 54, y0 + fh - 56
            elif style == "dark_metal":
                wx0, wx1 = bx0 + 30, bx0 + bw - 30
                wy0, wy1 = y0 + 38, y0 + fh - 38
            elif style == "brick":
                wx0, wx1 = bx0 + 46, bx0 + bw - 46
                wy0, wy1 = y0 + 48, y0 + fh - 52
            else:
                wx0, wx1 = bx0 + 34, bx0 + bw - 34
                wy0, wy1 = y0 + 52, y0 + fh - 56

            # Outer recessed reveal shadow
            albedo[wy0 - 6 : wy1 + 6, wx0 - 6 : wx1 + 6] *= 0.65
            height[wy0 - 6 : wy1 + 6, wx0 - 6 : wx1 + 6] -= 0.22

            # Protruding concrete/metal sill ledge at bottom
            albedo[wy1 : wy1 + 12, wx0 - 8 : wx1 + 8] = (0.52, 0.50, 0.48) if style != "dark_metal" else (0.20, 0.21, 0.23)
            height[wy1 : wy1 + 12, wx0 - 8 : wx1 + 8] = 0.92
            rough[wy1 : wy1 + 12, wx0 - 8 : wx1 + 8] = 0.68

            # Dark anodized window frame
            frame_col = (0.14, 0.15, 0.17) if style != "plaster" else (0.22, 0.16, 0.12)
            albedo[wy0:wy1, wx0:wx1] = frame_col
            height[wy0:wy1, wx0:wx1] = 0.34
            rough[wy0:wy1, wx0:wx1] = 0.42

            # Glass pane interior
            gx0, gx1 = wx0 + 9, wx1 - 9
            gy0, gy1 = wy0 + 9, wy1 - 9
            r = rng.random()
            if r < 0.38:
                # Warm cozy dusk lit Japanese room (ceiling light -> darker floor)
                warm_pal = [(1.0, 0.78, 0.42), (1.0, 0.85, 0.58), (0.98, 0.68, 0.34)]
                col = np.array(warm_pal[rng.integers(0, len(warm_pal))], dtype=np.float32)
                grad = np.linspace(1.15, 0.48, gy1 - gy0, dtype=np.float32)[:, None, None]
                albedo[gy0:gy1, gx0:gx1] = np.clip(col * 0.85 * grad, 0, 1)
                emis[gy0:gy1, gx0:gx1] = col * (0.70 + 0.55 * rng.random()) * grad
                rough[gy0:gy1, gx0:gx1] = 0.12
                # Optional upper curtain / blind strip
                if rng.random() < 0.45:
                    bh = int((gy1 - gy0) * (0.22 + 0.18 * rng.random()))
                    albedo[gy0 : gy0 + bh, gx0:gx1] *= 0.55
                    emis[gy0 : gy0 + bh, gx0:gx1] *= 0.35
            elif r < 0.48:
                # Subtle cool fluorescent studio/office room
                col = np.array((0.76, 0.86, 1.0), dtype=np.float32)
                grad = np.linspace(0.9, 0.45, gy1 - gy0, dtype=np.float32)[:, None, None]
                albedo[gy0:gy1, gx0:gx1] = col * 0.65 * grad
                emis[gy0:gy1, gx0:gx1] = col * 0.45 * grad
                rough[gy0:gy1, gx0:gx1] = 0.10
            else:
                # Unlit dark glass with subtle sky-reflection gradient (roughness=0.05!)
                grad = np.linspace(1.25, 0.70, gy1 - gy0, dtype=np.float32)[:, None, None]
                albedo[gy0:gy1, gx0:gx1] = np.array((0.10, 0.12, 0.17), dtype=np.float32) * grad
                rough[gy0:gy1, gx0:gx1] = 0.05
            height[gy0:gy1, gx0:gx1] = 0.15

            # Mullions (center vertical + optional transom bar)
            mx = (gx0 + gx1) // 2
            albedo[wy0:wy1, mx - 3 : mx + 3] = frame_col
            emis[wy0:wy1, mx - 3 : mx + 3] = 0.0
            rough[wy0:wy1, mx - 3 : mx + 3] = 0.42
            height[wy0:wy1, mx - 3 : mx + 3] = 0.34
            if style in ("cream_tile", "plaster", "dark_metal"):
                ty = gy0 + int((gy1 - gy0) * 0.30)
                albedo[ty - 2 : ty + 3, wx0:wx1] = frame_col
                emis[ty - 2 : ty + 3, wx0:wx1] = 0.0
                rough[ty - 2 : ty + 3, wx0:wx1] = 0.42


def generate_facade_style(style: str, seed: int):
    S = 1024
    noise_hi = fbm_tile(S, S, base_scale=16, octaves=3, seed=seed)
    noise_lo = fbm_tile(S, S, base_scale=128, octaves=3, seed=seed + 99)
    albedo = np.zeros((S, S, 3), dtype=np.float32)
    height = np.full((S, S), 0.72, dtype=np.float32)
    rough = np.full((S, S), 0.78, dtype=np.float32)
    emis = np.zeros((S, S, 3), dtype=np.float32)

    yy, xx = np.mgrid[0:S, 0:S]

    if style == "cream_tile":
        base = np.array((0.79, 0.74, 0.66), dtype=np.float32)
        albedo[:] = base * (0.92 + 0.14 * noise_lo[..., None])
        # Crisp Japanese ceramic tiles (32px wide x 16px tall)
        gx = (xx % 32) < 2
        gy = (yy % 16) < 2
        grout = gx | gy
        albedo[grout] *= 0.74
        height[grout] = 0.56
        # Slight per-tile tonal variation
        rng = np.random.default_rng(seed + 1)
        tile_var = rng.uniform(0.95, 1.04, (S // 16, S // 32)).astype(np.float32)
        tv = np.repeat(np.repeat(tile_var, 16, axis=0), 32, axis=1)
        albedo *= tv[..., None]
        rough[:] = 0.64 + 0.12 * noise_hi
        rough[grout] = 0.88

    elif style == "concrete":
        base = np.array((0.58, 0.59, 0.62), dtype=np.float32)
        albedo[:] = base * (0.90 + 0.16 * noise_lo[..., None] + 0.05 * noise_hi[..., None])
        # Formwork panel seams (128px x 128px)
        seam = ((xx % 128) < 3) | ((yy % 128) < 3)
        albedo[seam] *= 0.76
        height[seam] = 0.54
        # P-cone tie-rod dots
        px = ((xx + 32) % 64) - 32
        py = ((yy + 32) % 64) - 32
        dots = (px * px + py * py) < 14
        albedo[dots] *= 0.72
        height[dots] = 0.45
        rough[:] = 0.76 + 0.14 * noise_hi

    elif style == "brick":
        base = np.array((0.56, 0.31, 0.24), dtype=np.float32)
        row = yy // 16
        shift = (row % 2) * 24
        bx = ((xx + shift) % 48) < 3
        by = (yy % 16) < 3
        mortar = bx | by
        rng = np.random.default_rng(seed + 2)
        bvar = rng.uniform(0.84, 1.14, (S // 16, S // 48 + 2)).astype(np.float32)
        bi = ((xx + shift) // 48) % (S // 48)
        albedo[:] = base * bvar[row, bi][..., None] * (0.94 + 0.12 * noise_lo[..., None])
        albedo[mortar] = (0.36, 0.34, 0.32)
        height[:] = 0.76 + 0.04 * noise_hi
        height[mortar] = 0.50
        rough[:] = 0.82 + 0.10 * noise_hi

    elif style == "plaster":
        base = np.array((0.77, 0.68, 0.57), dtype=np.float32)
        albedo[:] = base * (0.88 + 0.18 * noise_lo[..., None] + 0.06 * noise_hi[..., None])
        height[:] = 0.72 + 0.08 * noise_hi
        rough[:] = 0.84 + 0.10 * noise_hi

    elif style == "dark_metal":
        base = np.array((0.20, 0.22, 0.26), dtype=np.float32)
        rib = np.sin(xx * (2.0 * math.pi / 16.0)) * 0.5 + 0.5
        albedo[:] = base * (0.88 + 0.16 * rib[..., None] + 0.06 * noise_lo[..., None])
        height[:] = 0.62 + 0.22 * rib
        rough[:] = 0.34 + 0.12 * noise_hi

    elif style == "mansion":
        base = np.array((0.78, 0.76, 0.73), dtype=np.float32)
        albedo[:] = base * (0.93 + 0.10 * noise_lo[..., None])
        grout = ((xx % 32) < 2) | ((yy % 16) < 2)
        albedo[grout] *= 0.82
        height[grout] = 0.62
        rough[:] = 0.72 + 0.10 * noise_hi

    draw_facade_windows(albedo, height, rough, emis, style, seed=seed + 50)

    save_rgb(albedo, OUT_DIR / f"facade_{style}_albedo.png")
    save_rgb(height_to_normal(height, strength=4.0), OUT_DIR / f"facade_{style}_normal.png")
    save_gray(rough, OUT_DIR / f"facade_{style}_rough.png")
    save_rgb(emis, OUT_DIR / f"facade_{style}_emissive.png")


def generate_shopfront():
    """1024x512 crisp ground-floor Shimokitazawa commercial shopfront strip (12.8m wide x 3.4m tall)."""
    W, H = 1024, 512
    noise = fbm_tile(H, W, base_scale=32, octaves=3, seed=77)
    albedo = np.full((H, W, 3), (0.36, 0.33, 0.30), dtype=np.float32) * (0.9 + 0.18 * noise[..., None])
    height = np.full((H, W), 0.72, dtype=np.float32)
    rough = np.full((H, W), 0.72, dtype=np.float32)
    emis = np.zeros((H, W, 3), dtype=np.float32)

    # 4 distinct Shimokitazawa storefronts across 1024px (each 256px = 3.2m wide)
    shops = [
        ("cafe",    (0.32, 0.22, 0.15), (1.0, 0.76, 0.38), 1.35),
        ("vintage", (0.24, 0.26, 0.28), (1.0, 0.86, 0.62), 1.15),
        ("izakaya", (0.28, 0.17, 0.12), (1.0, 0.62, 0.26), 1.45),
        ("shutter", (0.28, 0.30, 0.33), (0.0, 0.0, 0.0),   0.00),
    ]
    for i, (kind, trim, glow, gstr) in enumerate(shops):
        x0, x1 = i * 256, (i + 1) * 256
        # Upper signboard fascia band (y: 0..110)
        fascia_cols = [(0.16, 0.22, 0.18), (0.68, 0.22, 0.18), (0.18, 0.15, 0.14), (0.24, 0.25, 0.28)]
        albedo[12:102, x0 + 6 : x1 - 6] = fascia_cols[i]
        height[12:102, x0 + 6 : x1 - 6] = 0.88
        rough[12:102, x0 + 6 : x1 - 6] = 0.45
        if kind != "shutter":
            # Subtle glowing fascia strip / sign letters
            albedo[38:74, x0 + 28 : x1 - 28] = (0.98, 0.90, 0.74)
            emis[38:74, x0 + 28 : x1 - 28] = np.array(glow) * 0.65

        # Pillars on left/right of shop
        albedo[102:H, x0 : x0 + 16] = trim
        albedo[102:H, x1 - 16 : x1] = trim
        height[102:H, x0 : x0 + 16] = 0.84
        height[102:H, x1 - 16 : x1] = 0.84

        # Shop window / shutter body (y: 118..480)
        wx0, wx1 = x0 + 18, x1 - 18
        wy0, wy1 = 118, 488
        if kind == "shutter":
            yy = np.arange(wy0, wy1)[:, None]
            slat = (np.sin(yy * 0.55) * 0.5 + 0.5).astype(np.float32)
            albedo[wy0:wy1, wx0:wx1] = np.array(trim) * (0.78 + 0.34 * slat[..., None])
            height[wy0:wy1, wx0:wx1] = 0.52 + 0.20 * slat
            rough[wy0:wy1, wx0:wx1] = 0.42
        else:
            # Warm illuminated glass storefront with interior vertical glow & counter silhouette
            grad = np.linspace(1.15, 0.45, wy1 - wy0, dtype=np.float32)[:, None, None]
            albedo[wy0:wy1, wx0:wx1] = np.clip(np.array(glow) * 0.85 * grad, 0, 1)
            emis[wy0:wy1, wx0:wx1] = np.array(glow) * gstr * grad
            rough[wy0:wy1, wx0:wx1] = 0.08
            height[wy0:wy1, wx0:wx1] = 0.20
            # Lower kickplate / wood wainscoting
            albedo[430:wy1, wx0:wx1] = trim
            emis[430:wy1, wx0:wx1] = 0.0
            rough[430:wy1, wx0:wx1] = 0.65
            height[430:wy1, wx0:wx1] = 0.72
            # Vertical wood/steel storefront mullions
            for mx in (wx0 + 70, wx0 + 148):
                albedo[wy0:wy1, mx - 4 : mx + 4] = trim
                emis[wy0:wy1, mx - 4 : mx + 4] = 0.0
                rough[wy0:wy1, mx - 4 : mx + 4] = 0.55
                height[wy0:wy1, mx - 4 : mx + 4] = 0.68
            if kind == "izakaya":
                # Japanese lattice slats (koushi)
                for lx in range(wx0 + 12, wx1 - 12, 18):
                    albedo[wy0 + 50 : 430, lx : lx + 5] = trim
                    emis[wy0 + 50 : 430, lx : lx + 5] *= 0.15
                # Hanging noren curtain across top of doorway
                albedo[wy0 : wy0 + 78, wx0 + 8 : wx1 - 8] = (0.14, 0.18, 0.32)
                emis[wy0 : wy0 + 78, wx0 + 8 : wx1 - 8] *= 0.12
                rough[wy0 : wy0 + 78, wx0 + 8 : wx1 - 8] = 0.85

        # Concrete base plinth (y: 488..512)
        albedo[488:H, x0:x1] = (0.20, 0.20, 0.21)
        rough[488:H, x0:x1] = 0.85
        emis[488:H, x0:x1] = 0.0

    save_rgb(albedo, OUT_DIR / "shopfront_albedo.png")
    save_rgb(height_to_normal(height, strength=4.2), OUT_DIR / "shopfront_normal.png")
    save_gray(rough, OUT_DIR / "shopfront_rough.png")
    save_rgb(emis, OUT_DIR / "shopfront_emissive.png")


def generate_roofs_and_road():
    S = 1024
    yy, xx = np.mgrid[0:S, 0:S]

    # 1. Wet Rain-Slicked Asphalt Road (puddle roughness variation + crisp grit normal)
    grit = fbm_tile(S, S, base_scale=8, octaves=3, seed=201)
    puddle_n = fbm_tile(S, S, base_scale=128, octaves=4, seed=202)
    puddle = np.clip((puddle_n - 0.48) * 5.0, 0.0, 1.0)
    road_albedo = np.full((S, S, 3), (0.055, 0.058, 0.070), dtype=np.float32) * (0.82 + 0.30 * grit[..., None])
    # Wet puddles are slightly darker and mirror-smooth (roughness ~ 0.05!)
    road_albedo *= (1.0 - 0.38 * puddle[..., None])
    road_rough = 0.42 * (1.0 - puddle) + 0.05 * puddle + 0.06 * grit * (1.0 - puddle)
    road_h = grit * (1.0 - 0.85 * puddle)
    save_rgb(road_albedo, OUT_DIR / "road_wet_albedo.png")
    save_rgb(height_to_normal(road_h, strength=2.6), OUT_DIR / "road_wet_normal.png")
    save_gray(np.clip(road_rough, 0.04, 0.65), OUT_DIR / "road_wet_rough.png")

    # 2. Flat Weathered Concrete Roof (membranes + gravel + grime)
    rn1 = fbm_tile(S, S, base_scale=64, octaves=4, seed=301)
    rn2 = fbm_tile(S, S, base_scale=16, octaves=3, seed=302)
    roof_f = np.full((S, S, 3), (0.34, 0.34, 0.36), dtype=np.float32) * (0.80 + 0.32 * rn1[..., None])
    seam = ((xx % 128) < 3) | ((yy % 128) < 3)
    roof_f[seam] *= 0.82
    roof_h = 0.5 + 0.25 * rn2
    roof_h[seam] = 0.35
    save_rgb(roof_f, OUT_DIR / "roof_flat_albedo.png")
    save_rgb(height_to_normal(roof_h, strength=2.4), OUT_DIR / "roof_flat_normal.png")
    save_gray(np.clip(0.76 + 0.14 * rn2, 0.5, 0.95), OUT_DIR / "roof_flat_rough.png")

    # 3. Sloped Japanese Slate/Kawara Roof Tiles
    pn = fbm_tile(S, S, base_scale=32, octaves=3, seed=401)
    tile_row = (yy % 24) / 24.0
    tile_col = ((xx + (yy // 24 % 2) * 16) % 32) < 2
    roof_p = np.full((S, S, 3), (0.19, 0.20, 0.24), dtype=np.float32) * (0.84 + 0.26 * tile_row[..., None]) * (0.9 + 0.18 * pn[..., None])
    roof_p[tile_col] *= 0.78
    ph = 0.4 + 0.45 * tile_row
    ph[tile_col] = 0.30
    save_rgb(roof_p, OUT_DIR / "roof_pitched_albedo.png")
    save_rgb(height_to_normal(ph, strength=3.6), OUT_DIR / "roof_pitched_normal.png")
    save_gray(np.clip(0.58 + 0.16 * pn, 0.35, 0.85), OUT_DIR / "roof_pitched_rough.png")


def generate_signboard_atlas():
    """Generate glowing Japanese vertical neon/lightbox signboards atlas (4x2 signs in 512x512)."""
    img = Image.new("RGB", (512, 512), (25, 25, 30))
    draw = ImageDraw.Draw(img)
    signs = [
        ((240, 175, 70),  (45, 22, 12),   "珈琲"),
        ((215, 55, 48),   (255, 240, 220),"酒処"),
        ((245, 232, 200), (35, 30, 28),   "古着"),
        ((48, 178, 188),  (245, 252, 255),"LIVE"),
        ((238, 120, 45),  (255, 246, 225),"CURRY"),
        ((185, 48, 95),   (255, 236, 245),"BAR"),
        ((245, 205, 88),  (32, 26, 20),   "下北沢"),
        ((72, 138, 220),  (245, 250, 255),"本多"),
    ]
    # Try macOS Hiragino / PingFang CJK font
    font = None
    for fp in [
        "/System/Library/Fonts/ヒラギノ角ゴシック W6.ttc",
        "/System/Library/Fonts/Hiragino Sans GB.ttc",
        "/System/Library/Fonts/PingFang.ttc",
        "/System/Library/Fonts/Supplemental/Arial Bold.ttf",
    ]:
        if Path(fp).exists():
            try:
                font = ImageFont.truetype(fp, 44)
                break
            except Exception:
                pass
    if font is None:
        font = ImageFont.load_default()

    for idx, (bg, fg, text) in enumerate(signs):
        col = idx % 4
        row = idx // 4
        x0, y0 = col * 128, row * 256
        draw.rectangle([x0 + 6, y0 + 6, x0 + 122, y0 + 250], fill=bg, outline=(30, 30, 35), width=5)
        draw.rectangle([x0 + 14, y0 + 14, x0 + 114, y0 + 242], outline=fg, width=2)
        # Draw characters vertically stacked
        chars = list(text)
        step = min(56, 190 // max(1, len(chars)))
        start_y = y0 + 128 - (step * len(chars)) // 2
        for ci, ch in enumerate(chars):
            draw.text((x0 + 64, start_y + ci * step + step // 2), ch, fill=fg, font=font, anchor="mm")

    img.save(OUT_DIR / "signboards_emissive.png", format="PNG")


def main():
    styles = ["cream_tile", "concrete", "brick", "plaster", "dark_metal", "mansion"]
    for i, st in enumerate(styles):
        generate_facade_style(st, seed=100 + i * 17)
        print(f"Generated PBR suite: facade_{st}")
    generate_shopfront()
    print("Generated PBR suite: shopfront")
    generate_roofs_and_road()
    print("Generated PBR suites: road_wet, roof_flat, roof_pitched")
    generate_signboard_atlas()
    print("Generated Japanese signboard atlas: signboards_emissive.png")
    print(f"All crisp PBR textures written to {OUT_DIR}")


if __name__ == "__main__":
    main()
