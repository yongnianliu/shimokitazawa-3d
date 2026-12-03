#!/usr/bin/env python3
"""Combine our photorealistic AI orthographic Shimokitazawa storefront photo +
PolyHaven CC0 real photogrammetry scanned PBR textures (concrete, brick, plaster,
roof, asphalt) into ultra-crisp, non-repetitive Japanese urban PBR texture suites:
  - 3 photorealistic ground-floor shopfront suites (photo_shop_A/B/C) with
    automatically extracted glass roughness (<0.12) and warm tungsten interior emissive!
  - 4 real-scanned upper-floor facade suites (real PolyHaven concrete/brick/plaster +
    deep recessed dark Japanese window frames, blinds, sills & subtle dusk glow!)
  - Authentic green '下北沢南口商店街 / SHIMOKITAZAWA SOUTH ST.' entrance arch sign texture!
"""

import math
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageEnhance, ImageFont

REPO_ROOT = Path("/Users/yongnianliu/.gemini/antigravity/scratch/shimokitazawa-3d")
AI_SHOP_SRC = Path("/Users/yongnianliu/.gemini/antigravity/brain/e83266f3-3e44-4285-a414-649b6255420f/shimokitazawa_storefronts_elevation_v2_1796318487831.jpg")
POLY_DIR = REPO_ROOT / "raw/plateau_2025/polyhaven"
OUT_DIR = REPO_ROOT / "raw/plateau_2025/photo_textures"
OUT_DIR.mkdir(parents=True, exist_ok=True)


def load_font(size: int):
    for fp in [
        "/System/Library/Fonts/ヒラギノ角ゴシック W6.ttc",
        "/System/Library/Fonts/Hiragino Sans GB.ttc",
        "/System/Library/Fonts/PingFang.ttc",
        "/System/Library/Fonts/Supplemental/Arial Bold.ttf",
    ]:
        if Path(fp).exists():
            try:
                return ImageFont.truetype(fp, size)
            except Exception:
                pass
    return ImageFont.load_default()


def load_poly_map(role: str, slot: str, size=(1024, 1024), mode="RGB"):
    d = POLY_DIR / role
    for ext in ("jpg", "png"):
        p = d / f"{role}_{slot}.{ext}"
        if p.exists():
            img = Image.open(p).convert(mode)
            if img.size != size:
                img = img.resize(size, Image.Resampling.LANCZOS)
            return np.asarray(img, dtype=np.float32) / 255.0
    # Neutral fallback if a map slot was unavailable
    if slot == "normal":
        arr = np.zeros((size[1], size[0], 3), dtype=np.float32)
        arr[..., 0] = 0.5; arr[..., 1] = 0.5; arr[..., 2] = 1.0
        return arr
    if slot == "rough":
        return np.full((size[1], size[0]), 0.78, dtype=np.float32)
    return np.full((size[1], size[0], 3), 0.55, dtype=np.float32)


def height_to_normal(height: np.ndarray, strength: float = 2.6) -> np.ndarray:
    gx = (np.roll(height, -1, axis=1) - np.roll(height, 1, axis=1)) * 0.5 * strength
    gy = (np.roll(height, -1, axis=0) - np.roll(height, 1, axis=0)) * 0.5 * strength
    nx, ny, nz = -gx, gy, np.ones_like(height)
    inv = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz + 1e-8)
    return np.clip(np.stack([nx * inv * 0.5 + 0.5, ny * inv * 0.5 + 0.5, nz * inv * 0.5 + 0.5], axis=-1), 0, 1)


def save_rgb(arr, path: Path):
    u8 = arr if arr.dtype == np.uint8 else np.clip(arr * 255.0, 0, 255).astype(np.uint8)
    Image.fromarray(u8, mode="RGB").save(path, format="PNG")


def save_gray(arr, path: Path):
    u8 = arr if arr.dtype == np.uint8 else np.clip(arr * 255.0, 0, 255).astype(np.uint8)
    Image.fromarray(u8, mode="L").save(path, format="PNG")


def extract_shopfront_pbr(img_pil: Image.Image, prefix: str):
    """Extract crisp Normal, Glass Roughness, and Warm Tungsten Interior Emissive maps
    directly from our photorealistic orthographic storefront photograph!
    """
    img = img_pil.convert("RGB").resize((1024, 576), Image.Resampling.LANCZOS)
    rgb = np.asarray(img, dtype=np.float32) / 255.0
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    luma = 0.299 * r + 0.587 * g + 0.114 * b

    # Detect warm glowing shop interior lights (high brightness + warm yellow-orange chroma, inside window region)
    H, W = luma.shape
    yy, xx = np.mgrid[0:H, 0:W]
    in_window_band = (yy > int(H * 0.19)) & (yy < int(H * 0.88))
    warmth = np.clip((r - b) * 1.6, 0.0, 1.0)
    glow_mask = np.clip((luma - 0.36) * 2.2, 0.0, 1.0) * np.clip(warmth * 1.8, 0.0, 1.0) * in_window_band.astype(np.float32)

    # Emissive: warm interior tungsten lights + subtle glowing bulbs (never flat full-wall glare!)
    emis = rgb * (glow_mask[..., None] ** 1.35) * 1.15
    # Hot incandescent bulbs get extra punch for HDR Bloom
    hot_bulbs = np.clip((luma - 0.82) * 5.0, 0.0, 1.0) * in_window_band.astype(np.float32)
    emis = np.clip(emis + rgb * hot_bulbs[..., None] * 1.2, 0.0, 1.8)

    # Roughness: interior glass zones -> glossy 0.08..0.14 (catches dusk sky reflections!), wood/stucco/tiles -> matte 0.72..0.88
    rough = np.full((H, W), 0.78, dtype=np.float32) - 0.10 * (luma - 0.5)
    glass_zone = (glow_mask > 0.12)
    rough[glass_zone] = 0.08 + 0.06 * (1.0 - glow_mask[glass_zone])
    rough = np.clip(rough, 0.06, 0.90)

    # Subtle photographic relief Normal map
    norm = height_to_normal(luma, strength=2.2)

    save_rgb(rgb, OUT_DIR / f"{prefix}_albedo.png")
    save_rgb(norm, OUT_DIR / f"{prefix}_normal.png")
    save_gray(rough, OUT_DIR / f"{prefix}_rough.png")
    save_rgb(np.clip(emis, 0.0, 1.0), OUT_DIR / f"{prefix}_emissive.png")


def build_shopfront_variants():
    src = Image.open(AI_SHOP_SRC).convert("RGB").resize((1024, 576), Image.Resampling.LANCZOS)
    # Variant A: Original photorealistic 「下北沢 古着屋」 + 「珈琲とカレー」
    extract_shopfront_pbr(src, "photo_shop_A")
    print("Built photo_shop_A (original AI photo elevation)")

    # Variant B: Swap left/right shops + warm dusk izakaya/record-store color grade + custom weathered fascias
    left = src.crop((0, 0, 512, 576))
    right = src.crop((512, 0, 1024, 576))
    var_b = Image.new("RGB", (1024, 576))
    var_b.paste(ImageEnhance.Color(right).enhance(1.12), (0, 0))
    var_b.paste(ImageEnhance.Brightness(left).enhance(0.92), (512, 0))
    draw_b = ImageDraw.Draw(var_b)
    font_jp = load_font(40)
    # Repaint fascia signboards neatly with authentic Shimokitazawa shop names
    draw_b.rectangle([16, 20, 496, 102], fill=(38, 28, 24), outline=(22, 16, 14), width=3)
    draw_b.text((256, 61), "下北沢 酒処・呑み屋", fill=(242, 222, 185), font=font_jp, anchor="mm")
    draw_b.rectangle([528, 20, 1008, 102], fill=(138, 42, 34), outline=(45, 18, 16), width=3)
    draw_b.text((768, 61), "古書・レコード店", fill=(248, 236, 212), font=font_jp, anchor="mm")
    extract_shopfront_pbr(var_b, "photo_shop_B")
    print("Built photo_shop_B (izakaya + record/bookshop variant)")

    # Variant C: Cool indie boutique & livehouse/bar tone (NO horizontal flip so Japanese text stays legible!)
    var_c = Image.new("RGB", (1024, 576))
    var_c.paste(ImageEnhance.Contrast(ImageEnhance.Color(left).enhance(0.82)).enhance(1.08), (0, 0))
    var_c.paste(ImageEnhance.Color(right).enhance(0.88), (512, 0))
    draw_c = ImageDraw.Draw(var_c)
    draw_c.rectangle([16, 20, 496, 102], fill=(32, 36, 48), outline=(18, 20, 28), width=3)
    draw_c.text((256, 61), "LIVE BAR & USED", fill=(242, 198, 118), font=font_jp, anchor="mm")
    draw_c.rectangle([528, 20, 1008, 102], fill=(30, 52, 44), outline=(18, 30, 26), width=3)
    draw_c.text((768, 61), "CAFE & CURRY", fill=(240, 228, 198), font=font_jp, anchor="mm")
    extract_shopfront_pbr(var_c, "photo_shop_C")
    print("Built photo_shop_C (indie live bar + cafe variant, unmirrored text)")


def build_scanned_upper_facade(role: str, out_name: str, tint=(1.0, 1.0, 1.0), seed=10):
    """Composite realistic recessed dark Japanese anodized aluminum windows, blinds,
    concrete sills, vertical drain pipes & subtle dusk indoor lighting DIRECTLY over
    real PolyHaven CC0 photogrammetry scanned walls (concrete / brick / plaster)!
    """
    S = 1024
    albedo = load_poly_map(role, "albedo", (S, S), "RGB") * np.array(tint, dtype=np.float32)
    albedo = np.clip(albedo, 0.0, 1.0)
    normal = load_poly_map(role, "normal", (S, S), "RGB")
    rough = load_poly_map(role, "rough", (S, S), "L")
    rough = np.clip(rough * 0.95 + 0.08, 0.55, 0.94)  # ensure wall stays matte > 0.55!
    emis = np.zeros((S, S, 3), dtype=np.float32)

    rng = np.random.default_rng(seed)
    n_floors, n_bays = 3, 3  # 3 floors x 3 bays across 10.5m x 9.6m -> crisp realistic Tokyo scale!
    fh = S // n_floors
    bw = S // n_bays

    # Add realistic vertical rain-water weathering & horizontal concrete floor belt seams
    for fl in range(n_floors):
        y0 = fl * fh
        albedo[y0 : y0 + 12, :] *= 0.72
        normal[y0 : y0 + 12, :] = (0.5, 0.25, 0.9)
        for dy in range(12, 36):
            albedo[y0 + dy, :] *= (0.86 + 0.14 * (dy - 12) / 24.0)

        for bay in range(n_bays):
            bx0 = bay * bw
            wx0, wx1 = bx0 + 42, bx0 + bw - 42
            wy0, wy1 = y0 + 62, y0 + fh - 56

            # Deep recessed architectural shadow reveal around window opening
            albedo[wy0 - 10 : wy1 + 8, wx0 - 10 : wx1 + 10] *= 0.42
            normal[wy0 - 10 : wy0, wx0 - 8 : wx1 + 8] = (0.5, 0.15, 0.85)
            normal[wy0:wy1, wx0 - 10 : wx0] = (0.85, 0.5, 0.85)
            normal[wy0:wy1, wx1 : wx1 + 10] = (0.15, 0.5, 0.85)

            # Protruding weathered concrete sill + rain streak below corners
            albedo[wy1 : wy1 + 16, wx0 - 12 : wx1 + 12] = np.clip(albedo[wy1 : wy1 + 16, wx0 - 12 : wx1 + 12] * 0.85 + 0.10, 0, 1)
            normal[wy1 : wy1 + 8, wx0 - 12 : wx1 + 12] = (0.5, 0.88, 0.85)
            # Authentic dark Tokyo rain streaks dripping down from left & right sill edges
            for sx in (wx0 - 8, wx1 + 4):
                streak_h = min(fh - (wy1 - y0) - 18, 48)
                for dy in range(streak_h):
                    k = 0.74 + 0.26 * (dy / max(1, streak_h))
                    albedo[wy1 + 16 + dy, sx : sx + 8] *= k

            # Dark anodized aluminum window outer frame
            frame_col = (0.11, 0.12, 0.14)
            albedo[wy0:wy1, wx0:wx1] = frame_col
            rough[wy0:wy1, wx0:wx1] = 0.42
            normal[wy0:wy1, wx0:wx1] = (0.5, 0.5, 1.0)

            # Glass pane (roughness = 0.05 -> triggers Web 3D Parallax Interior Mapping + sky reflections!)
            gx0, gx1 = wx0 + 10, wx1 - 10
            gy0, gy1 = wy0 + 10, wy1 - 10
            r = rng.random()
            if r < 0.35:
                # Warm cozy dusk room (subtle — lets Web 3D Parallax Interior Mapping shine!)
                col = np.array([(1.0, 0.76, 0.42), (1.0, 0.84, 0.58), (0.96, 0.65, 0.32)][rng.integers(0, 3)], dtype=np.float32)
                grad = np.linspace(0.95, 0.36, gy1 - gy0, dtype=np.float32)[:, None, None]
                albedo[gy0:gy1, gx0:gx1] = col * 0.40 * grad
                emis[gy0:gy1, gx0:gx1] = col * (0.28 + 0.22 * rng.random()) * grad
                rough[gy0:gy1, gx0:gx1] = 0.06
                # Realistic venetian blind slats in top 30% of some windows
                if rng.random() < 0.55:
                    bh = int((gy1 - gy0) * (0.25 + 0.22 * rng.random()))
                    yy_b = np.arange(bh)[:, None]
                    slat = (0.55 + 0.30 * ((yy_b % 6) < 3)).astype(np.float32)
                    albedo[gy0 : gy0 + bh, gx0:gx1] *= slat[..., None] * 0.65
                    emis[gy0 : gy0 + bh, gx0:gx1] *= slat[..., None] * 0.32
            else:
                # Deep reflective twilight glass (dark navy tint, crisp 0.05 roughness!)
                grad = np.linspace(1.18, 0.62, gy1 - gy0, dtype=np.float32)[:, None, None]
                albedo[gy0:gy1, gx0:gx1] = np.array((0.06, 0.08, 0.12), dtype=np.float32) * grad
                rough[gy0:gy1, gx0:gx1] = 0.05

            # Sliding Japanese sash center mullion + narrow steel safety bar across lower third
            mx = (gx0 + gx1) // 2
            albedo[wy0:wy1, mx - 4 : mx + 4] = frame_col
            emis[wy0:wy1, mx - 4 : mx + 4] = 0.0
            rough[wy0:wy1, mx - 4 : mx + 4] = 0.42
            bar_y = gy1 - int((gy1 - gy0) * 0.24)
            albedo[bar_y - 3 : bar_y + 3, wx0:wx1] = (0.16, 0.17, 0.19)
            emis[bar_y - 3 : bar_y + 3, wx0:wx1] = 0.0
            rough[bar_y - 3 : bar_y + 3, wx0:wx1] = 0.38

    # Vertical exterior PVC rain drain pipe along right edge of facade tile
    albedo[:, S - 22 : S - 8] = (0.28, 0.29, 0.31)
    normal[:, S - 22 : S - 15] = (0.2, 0.5, 0.9)
    normal[:, S - 15 : S - 8] = (0.8, 0.5, 0.9)
    rough[:, S - 22 : S - 8] = 0.48

    save_rgb(albedo, OUT_DIR / f"{out_name}_albedo.png")
    save_rgb(normal, OUT_DIR / f"{out_name}_normal.png")
    save_gray(rough, OUT_DIR / f"{out_name}_rough.png")
    save_rgb(emis, OUT_DIR / f"{out_name}_emissive.png")
    print(f"Built scanned upper facade: {out_name} (from PolyHaven {role})")


def build_south_st_arch_sign():
    """Authentic green Shimokitazawa Minamiguchi Shotengai (下北沢南口商店街) steel arch banner!"""
    W, H = 1024, 256
    img = Image.new("RGB", (W, H), (22, 92, 54))
    draw = ImageDraw.Draw(img)
    # Weathered green metal arch sign panel with crisp white inner border
    draw.rectangle([10, 10, W - 10, H - 10], fill=(20, 98, 56), outline=(235, 240, 232), width=6)
    draw.rectangle([22, 22, W - 22, H - 22], outline=(165, 210, 178), width=2)
    f_jp = load_font(86)
    f_en = load_font(34)
    draw.text((W // 2, 102), "下北沢南口商店街", fill=(248, 252, 244), font=f_jp, anchor="mm")
    draw.text((W // 2, 194), "SHIMOKITAZAWA SOUTH ST.", fill=(224, 244, 228), font=f_en, anchor="mm")
    img.save(OUT_DIR / "arch_south_st.png", format="PNG")
    print("Built authentic green Shimokitazawa South St. entry arch banner!")


def copy_poly_roof_and_asphalt():
    for role in ("roof", "asphalt", "concrete"):
        for slot, mode in [("albedo", "RGB"), ("normal", "RGB"), ("rough", "L")]:
            arr = load_poly_map(role, slot, (1024, 1024), mode)
            if mode == "RGB":
                save_rgb(arr, OUT_DIR / f"poly_{role}_{slot}.png")
            else:
                save_gray(arr, OUT_DIR / f"poly_{role}_{slot}.png")
    print("Prepared PolyHaven roof, asphalt & raw concrete PBR maps")


def main():
    build_shopfront_variants()
    build_scanned_upper_facade("concrete", "upper_concrete", tint=(0.94, 0.92, 0.90), seed=11)
    build_scanned_upper_facade("brick",    "upper_brick",    tint=(0.90, 0.82, 0.78), seed=22)
    build_scanned_upper_facade("plaster",  "upper_plaster",  tint=(0.96, 0.90, 0.82), seed=33)
    build_scanned_upper_facade("concrete", "upper_dark",     tint=(0.45, 0.47, 0.52), seed=44)
    build_south_st_arch_sign()
    copy_poly_roof_and_asphalt()
    print(f"All photo-realistic PBR suites ready in {OUT_DIR}")


if __name__ == "__main__":
    main()
