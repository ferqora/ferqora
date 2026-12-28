#!/usr/bin/env python3
"""
Generates optimized, CSP-compliant self-hosted WebP studio imagery for FERQORA's
KOVA Studio & Goods demo catalog and 4 storefront theme presets (Dawn, Atelier,
Pulse, Botanica).

Outputs to:
  apps/storefront/public/assets/demo/*.webp
  apps/admin/public/assets/demo/*.webp  (mirrored so local dev servers on separate ports also display thumbnails)
"""
from __future__ import annotations

import math
from pathlib import Path
from PIL import Image, ImageDraw, ImageEnhance, ImageFilter

ROOT = Path(__file__).resolve().parents[1]
SF_OUT = ROOT / "apps" / "storefront" / "public" / "assets" / "demo"
ADMIN_OUT = ROOT / "apps" / "admin" / "public" / "assets" / "demo"
ARTIFACT_DIR = Path("/Users/duongtrinh/.gemini/antigravity/brain/2e3800b7-aa4a-4824-893e-efcef5ddb004")


def hex_rgb(code: str) -> tuple[int, int, int]:
    h = code.lstrip("#")
    return (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16))


def lerp(a: int, b: int, t: float) -> int:
    return int(round(a + (b - a) * t))


def make_studio_backdrop(
    w: int, h: int, top_hex: str, bottom_hex: str, glow_hex: str, glow_pos: tuple[float, float] = (0.5, 0.38)
) -> Image.Image:
    t_rgb = hex_rgb(top_hex)
    b_rgb = hex_rgb(bottom_hex)
    g_rgb = hex_rgb(glow_hex)
    img = Image.new("RGB", (w, h), t_rgb)
    px = img.load()
    gx, gy = w * glow_pos[0], h * glow_pos[1]
    max_r = math.hypot(w, h) * 0.55
    for y in range(h):
        ty = y / max(1, h - 1)
        br = lerp(t_rgb[0], b_rgb[0], ty)
        bg = lerp(t_rgb[1], b_rgb[1], ty)
        bb = lerp(t_rgb[2], b_rgb[2], ty)
        for x in range(w):
            d = math.hypot(x - gx, y - gy)
            g = max(0.0, 1.0 - d / max_r) ** 2.2 * 0.42
            px[x, y] = (
                min(255, int(br + (g_rgb[0] - br) * g)),
                min(255, int(bg + (g_rgb[1] - bg) * g)),
                min(255, int(bb + (g_rgb[2] - bb) * g)),
            )
    return img


def add_soft_shadow(base: Image.Image, bbox: tuple[int, int, int, int], blur: int = 26, alpha: int = 44) -> None:
    overlay = Image.new("RGBA", base.size, (0, 0, 0, 0))
    d = ImageDraw.Draw(overlay)
    d.ellipse(bbox, fill=(20, 20, 24, alpha))
    overlay = overlay.filter(ImageFilter.GaussianBlur(blur))
    base.paste(overlay, (0, 0), overlay)


def draw_product_art(kind: str, w: int = 900, h: int = 1125) -> Image.Image:
    # Supersample 2x for crisp vector-grade edges
    sw, sh = w * 2, h * 2
    palettes = {
        "lamp": ("#F5F4F0", "#E7E5DE", "#FFFFFF"),
        "keyboard": ("#F2F4F7", "#E3E8EF", "#FFFFFF"),
        "carafe": ("#F7F5F0", "#EAE4D9", "#FFFFFF"),
        "mugs": ("#F5F4EF", "#E6E4DC", "#FFFFFF"),
        "pack": ("#F2F3F5", "#E2E5EA", "#FFFFFF"),
        "sleeve": ("#F8F5F0", "#ECE4D9", "#FFFFFF"),
        "tumbler": ("#F3F4F6", "#E4E7EC", "#FFFFFF"),
        "candle": ("#F8F6F1", "#EAE5DA", "#FFFFFF"),
        "wash": ("#F5F6F0", "#E6E8DC", "#FFFFFF"),
        "incense": ("#F8F5EE", "#EAE2D3", "#FFFFFF"),
        "digital-lighting": ("#F1F2F4", "#E2E4E9", "#FFFFFF"),
        "digital-desk": ("#EFF3F8", "#DFE6F0", "#FFFFFF"),
    }
    top, bot, glow = palettes[kind]
    base = make_studio_backdrop(sw, sh, top, bot, glow)
    draw = ImageDraw.Draw(base, "RGBA")

    # Subtle studio horizon plinth line
    horizon_y = int(sh * 0.74)
    draw.rectangle([0, horizon_y, sw, sh], fill=(0, 0, 0, 10))
    add_soft_shadow(base, (int(sw * 0.24), int(sh * 0.70), int(sw * 0.76), int(sh * 0.79)), blur=34, alpha=52)

    if kind == "lamp":
        # Architectural anodized aluminum desk lamp
        # Warm light cone
        cone = Image.new("RGBA", (sw, sh), (0, 0, 0, 0))
        cd = ImageDraw.Draw(cone)
        cd.polygon(
            [(int(sw * 0.36), int(sh * 0.36)), (int(sw * 0.64), int(sh * 0.36)),
             (int(sw * 0.76), int(sh * 0.75)), (int(sw * 0.24), int(sh * 0.75))],
            fill=(255, 224, 168, 80),
        )
        cone = cone.filter(ImageFilter.GaussianBlur(40))
        base.paste(cone, (0, 0), cone)
        draw = ImageDraw.Draw(base, "RGBA")
        # Base disc
        draw.rounded_rectangle([int(sw * 0.34), int(sh * 0.71), int(sw * 0.66), int(sh * 0.75)], radius=22, fill=(42, 44, 48, 255))
        # Stem
        draw.rectangle([int(sw * 0.488), int(sh * 0.33), int(sw * 0.512), int(sh * 0.72)], fill=(54, 57, 62, 255))
        # Dome shade
        draw.pieslice([int(sw * 0.28), int(sh * 0.22), int(sw * 0.72), int(sh * 0.52)], 180, 360, fill=(32, 34, 38, 255))
        draw.ellipse([int(sw * 0.28), int(sh * 0.34), int(sw * 0.72), int(sh * 0.39)], fill=(250, 232, 195, 255))

    elif kind == "keyboard":
        # Compact 75% CNC mechanical keyboard
        draw.rounded_rectangle([int(sw * 0.14), int(sh * 0.39), int(sw * 0.86), int(sh * 0.69)], radius=36, fill=(36, 40, 48, 255))
        draw.rounded_rectangle([int(sw * 0.16), int(sh * 0.41), int(sw * 0.84), int(sh * 0.67)], radius=24, fill=(24, 27, 33, 255))
        rows = 5
        cols = 13
        x0, y0 = int(sw * 0.185), int(sh * 0.43)
        kw, kh = int(sw * 0.044), int(sh * 0.038)
        gap = int(sw * 0.005)
        for r in range(rows):
            for c in range(cols):
                if r == 4 and 3 <= c <= 8:
                    continue
                kx = x0 + c * (kw + gap)
                ky = y0 + r * (kh + gap)
                if r == 0 and c == 0:
                    fill = (186, 74, 46, 255)
                elif r == 0 and c == cols - 1:
                    fill = (30, 78, 216, 255)
                elif c == 0 or c == cols - 1 or r == 4:
                    fill = (74, 80, 90, 255)
                else:
                    fill = (238, 236, 230, 255)
                draw.rounded_rectangle([kx, ky, kx + kw, ky + kh], radius=8, fill=fill)
        # Spacebar
        draw.rounded_rectangle(
            [x0 + 3 * (kw + gap), y0 + 4 * (kh + gap), x0 + 9 * (kw + gap) - gap, y0 + 4 * (kh + gap) + kh],
            radius=8,
            fill=(238, 236, 230, 255),
        )

    elif kind == "carafe":
        # Japanese pour-over carafe with walnut collar
        draw.polygon(
            [(int(sw * 0.41), int(sh * 0.36)), (int(sw * 0.59), int(sh * 0.36)),
             (int(sw * 0.67), int(sh * 0.73)), (int(sw * 0.33), int(sh * 0.73))],
            fill=(248, 245, 238, 255),
        )
        # Dripper cone on top
        draw.polygon(
            [(int(sw * 0.35), int(sh * 0.22)), (int(sw * 0.65), int(sh * 0.22)),
             (int(sw * 0.56), int(sh * 0.37)), (int(sw * 0.44), int(sh * 0.37))],
            fill=(238, 233, 224, 255),
        )
        # Walnut collar
        draw.rounded_rectangle([int(sw * 0.40), int(sh * 0.39), int(sw * 0.60), int(sh * 0.49)], radius=14, fill=(116, 74, 46, 255))
        draw.line([(int(sw * 0.40), int(sh * 0.44)), (int(sw * 0.60), int(sh * 0.44))], fill=(78, 48, 28, 255), width=6)
        # Carafe rim highlight
        draw.ellipse([int(sw * 0.35), int(sh * 0.205), int(sw * 0.65), int(sh * 0.235)], fill=(226, 220, 210, 255))

    elif kind == "mugs":
        # Two ceramic stoneware mugs: Ash White & Deep Moss
        # Left mug (Ash White)
        draw.rounded_rectangle([int(sw * 0.22), int(sh * 0.42), int(sw * 0.46), int(sh * 0.73)], radius=32, fill=(244, 241, 234, 255), outline=(218, 214, 206, 255), width=4)
        draw.arc([int(sw * 0.14), int(sh * 0.48), int(sw * 0.27), int(sh * 0.65)], 90, 270, fill=(235, 231, 224, 255), width=18)
        # Right mug (Deep Moss)
        draw.rounded_rectangle([int(sw * 0.52), int(sh * 0.40), int(sw * 0.76), int(sh * 0.73)], radius=32, fill=(44, 78, 63, 255))
        draw.arc([int(sw * 0.71), int(sh * 0.46), int(sw * 0.84), int(sh * 0.64)], 270, 90, fill=(44, 78, 63, 255), width=18)
        # Terracotta raw clay foot
        draw.rectangle([int(sw * 0.52), int(sh * 0.69), int(sw * 0.76), int(sh * 0.73)], fill=(192, 168, 145, 255))
        draw.rectangle([int(sw * 0.22), int(sh * 0.69), int(sw * 0.46), int(sh * 0.73)], fill=(206, 186, 165, 255))

    elif kind == "pack":
        # Minimalist slate weatherproof commuter backpack
        draw.arc([int(sw * 0.43), int(sh * 0.17), int(sw * 0.57), int(sh * 0.28)], 180, 360, fill=(42, 47, 54, 255), width=16)
        draw.rounded_rectangle([int(sw * 0.27), int(sh * 0.23), int(sw * 0.73), int(sh * 0.74)], radius=78, fill=(58, 65, 74, 255))
        # Front pocket seam
        draw.rounded_rectangle([int(sw * 0.31), int(sh * 0.47), int(sw * 0.69), int(sh * 0.70)], radius=36, fill=(48, 54, 62, 255))
        # Waterproof zipper line
        draw.line([(int(sw * 0.32), int(sh * 0.43)), (int(sw * 0.68), int(sh * 0.43))], fill=(26, 30, 36, 255), width=10)
        draw.rounded_rectangle([int(sw * 0.48), int(sh * 0.415), int(sw * 0.52), int(sh * 0.45)], radius=6, fill=(20, 22, 26, 255))

    elif kind == "sleeve":
        # Full-grain cognac leather laptop sleeve
        draw.rounded_rectangle([int(sw * 0.18), int(sh * 0.33), int(sw * 0.82), int(sh * 0.71)], radius=30, fill=(144, 86, 48, 255))
        # Envelope flap
        draw.polygon(
            [(int(sw * 0.18), int(sh * 0.35)), (int(sw * 0.82), int(sh * 0.35)),
             (int(sw * 0.50), int(sh * 0.53))],
            fill=(128, 74, 40, 255),
        )
        # Subtle stitching line
        draw.rounded_rectangle([int(sw * 0.20), int(sh * 0.35), int(sw * 0.80), int(sh * 0.69)], radius=24, outline=(182, 128, 86, 170), width=4)
        # Brass snap button
        draw.ellipse([int(sw * 0.48), int(sh * 0.50), int(sw * 0.52), int(sh * 0.54)], fill=(202, 168, 98, 255))

    elif kind == "tumbler":
        # Matte titanium insulated travel tumbler
        draw.rounded_rectangle([int(sw * 0.36), int(sh * 0.21), int(sw * 0.64), int(sh * 0.28)], radius=18, fill=(28, 30, 34, 255))
        draw.rounded_rectangle([int(sw * 0.35), int(sh * 0.27), int(sw * 0.65), int(sh * 0.74)], radius=32, fill=(176, 182, 190, 255))
        # Specular brushed metal highlight strip
        draw.rectangle([int(sw * 0.41), int(sh * 0.27), int(sw * 0.47), int(sh * 0.74)], fill=(214, 219, 226, 160))
        draw.rectangle([int(sw * 0.57), int(sh * 0.27), int(sw * 0.64), int(sh * 0.74)], fill=(142, 148, 156, 120))

    elif kind == "candle":
        # Ceramic soy candle + walnut lid
        draw.rounded_rectangle([int(sw * 0.31), int(sh * 0.38), int(sw * 0.69), int(sh * 0.73)], radius=26, fill=(242, 237, 226, 255), outline=(218, 211, 198, 255), width=4)
        # Walnut lid resting on top
        draw.rounded_rectangle([int(sw * 0.32), int(sh * 0.34), int(sw * 0.68), int(sh * 0.39)], radius=12, fill=(116, 76, 48, 255))
        # Minimalist label rectangle (no text)
        draw.rounded_rectangle([int(sw * 0.38), int(sh * 0.48), int(sw * 0.62), int(sh * 0.62)], radius=6, fill=(252, 250, 246, 255), outline=(210, 204, 192, 255), width=3)
        draw.line([(int(sw * 0.42), int(sh * 0.54)), (int(sw * 0.58), int(sh * 0.54))], fill=(62, 66, 60, 200), width=5)
        draw.line([(int(sw * 0.45), int(sh * 0.57)), (int(sw * 0.55), int(sh * 0.57))], fill=(140, 138, 130, 180), width=4)

    elif kind == "wash":
        # Apothecary amber glass pump bottle
        # Pump neck & spout
        draw.rectangle([int(sw * 0.46), int(sh * 0.23), int(sw * 0.54), int(sh * 0.32)], fill=(30, 32, 34, 255))
        draw.rounded_rectangle([int(sw * 0.44), int(sh * 0.19), int(sw * 0.62), int(sh * 0.235)], radius=10, fill=(26, 28, 30, 255))
        # Amber glass bottle body
        draw.rounded_rectangle([int(sw * 0.33), int(sh * 0.31), int(sw * 0.67), int(sh * 0.74)], radius=56, fill=(116, 62, 24, 255))
        # Glass highlight
        draw.rounded_rectangle([int(sw * 0.37), int(sh * 0.35), int(sw * 0.41), int(sh * 0.70)], radius=14, fill=(176, 114, 62, 130))
        # Apothecary cream label
        draw.rounded_rectangle([int(sw * 0.37), int(sh * 0.45), int(sw * 0.63), int(sh * 0.64)], radius=6, fill=(247, 245, 238, 255))
        draw.line([(int(sw * 0.41), int(sh * 0.52)), (int(sw * 0.59), int(sh * 0.52))], fill=(30, 77, 59, 220), width=6)
        draw.line([(int(sw * 0.44), int(sh * 0.56)), (int(sw * 0.56), int(sh * 0.56))], fill=(120, 124, 118, 200), width=4)

    elif kind == "incense":
        # Solid brushed brass incense dish
        draw.ellipse([int(sw * 0.22), int(sh * 0.56), int(sw * 0.78), int(sh * 0.74)], fill=(196, 162, 88, 255))
        draw.ellipse([int(sw * 0.25), int(sh * 0.575), int(sw * 0.75), int(sh * 0.71)], fill=(218, 186, 112, 255))
        # Center brass sphere holder
        draw.ellipse([int(sw * 0.45), int(sh * 0.59), int(sw * 0.55), int(sh * 0.67)], fill=(172, 138, 66, 255))
        # Slender sandalwood incense stick angled upward
        draw.line([(int(sw * 0.50), int(sh * 0.62)), (int(sw * 0.76), int(sh * 0.28))], fill=(138, 92, 54, 255), width=10)

    elif kind == "digital-lighting":
        # Sleek tablet displaying warm lighting architecture lookbook
        draw.rounded_rectangle([int(sw * 0.21), int(sh * 0.22), int(sw * 0.79), int(sh * 0.74)], radius=36, fill=(24, 26, 30, 255))
        draw.rounded_rectangle([int(sw * 0.235), int(sh * 0.245), int(sw * 0.765), int(sh * 0.715)], radius=22, fill=(244, 240, 232, 255))
        # Architectural arch & sunlit geometry inside screen
        draw.pieslice([int(sw * 0.33), int(sh * 0.30), int(sw * 0.67), int(sh * 0.64)], 180, 360, fill=(214, 162, 108, 255))
        draw.rectangle([int(sw * 0.33), int(sh * 0.47), int(sw * 0.67), int(sh * 0.65)], fill=(214, 162, 108, 255))
        draw.ellipse([int(sw * 0.43), int(sh * 0.38), int(sw * 0.57), int(sh * 0.50)], fill=(252, 244, 224, 255))

    elif kind == "digital-desk":
        # Blueprint grid tablet + stylus
        draw.rounded_rectangle([int(sw * 0.19), int(sh * 0.25), int(sw * 0.81), int(sh * 0.71)], radius=34, fill=(18, 24, 38, 255))
        draw.rounded_rectangle([int(sw * 0.215), int(sh * 0.275), int(sw * 0.785), int(sh * 0.685)], radius=20, fill=(24, 36, 62, 255))
        # Blueprint architectural grid
        for gx in range(int(sw * 0.25), int(sw * 0.77), 56):
            draw.line([(gx, int(sh * 0.29)), (gx, int(sh * 0.67))], fill=(59, 130, 246, 55), width=2)
        for gy in range(int(sh * 0.31), int(sh * 0.67), 56):
            draw.line([(int(sw * 0.23), gy), (int(sw * 0.77), gy)], fill=(59, 130, 246, 55), width=2)
        # Modular desk layout blocks
        draw.rounded_rectangle([int(sw * 0.28), int(sh * 0.34), int(sw * 0.72), int(sh * 0.52)], radius=12, outline=(147, 197, 253, 220), width=5)
        draw.rounded_rectangle([int(sw * 0.34), int(sh * 0.56), int(sw * 0.66), int(sh * 0.63)], radius=10, outline=(96, 165, 250, 220), width=5)

    return base.resize((w, h), Image.Resampling.LANCZOS)


def compose_hero(
    w: int, h: int, top_hex: str, bot_hex: str, glow_hex: str, cards: list[Image.Image], dark: bool = False
) -> Image.Image:
    canvas = make_studio_backdrop(w, h, top_hex, bot_hex, glow_hex, glow_pos=(0.65, 0.35))
    # Place 3 overlapping editorial framed studio cards cleanly
    positions = [
        (int(w * 0.07), int(h * 0.14), int(w * 0.36), int(h * 0.74)),
        (int(w * 0.36), int(h * 0.08), int(w * 0.34), int(h * 0.82)),
        (int(w * 0.64), int(h * 0.18), int(w * 0.30), int(h * 0.68)),
    ]
    border_col = (255, 255, 255, 36) if dark else (255, 255, 255, 220)
    for idx, (x, y, cw, ch) in enumerate(positions):
        src = cards[idx % len(cards)].copy()
        # Center crop to target aspect
        sw, sh = src.size
        target_ratio = cw / ch
        src_ratio = sw / sh
        if src_ratio > target_ratio:
            nw = int(sh * target_ratio)
            left = (sw - nw) // 2
            src = src.crop((left, 0, left + nw, sh))
        else:
            nh = int(sw / target_ratio)
            top = (sh - nh) // 2
            src = src.crop((0, top, sw, top + nh))
        src = src.resize((cw, ch), Image.Resampling.LANCZOS)
        add_soft_shadow(canvas, (x - 10, y + 18, x + cw + 14, y + ch + 26), blur=22, alpha=58 if dark else 34)
        canvas.paste(src, (x, y))
        d = ImageDraw.Draw(canvas, "RGBA")
        d.rectangle([x, y, x + cw - 1, y + ch - 1], outline=border_col, width=3)
    return canvas


def save_dual(img: Image.Image, filename: str, quality: int = 86) -> None:
    SF_OUT.mkdir(parents=True, exist_ok=True)
    ADMIN_OUT.mkdir(parents=True, exist_ok=True)
    for target in (SF_OUT / filename, ADMIN_OUT / filename):
        img.save(target, format="WEBP", quality=quality, method=6)


def main() -> None:
    # 1. Convert generated authentic studio photographs if present
    real_hero_dawn = ARTIFACT_DIR / "hero_dawn_1796612403585.jpg"
    real_headphones = ARTIFACT_DIR / "prod_headphones_1796612409962.jpg"
    real_linen = ARTIFACT_DIR / "prod_linen_1796612417241.jpg"

    if real_hero_dawn.exists():
        img = Image.open(real_hero_dawn).convert("RGB").resize((1280, 800), Image.Resampling.LANCZOS)
        save_dual(img, "hero-dawn.webp", quality=85)
        # Editorial craft close-up crop
        editorial = img.crop((140, 60, 1140, 740)).resize((1120, 760), Image.Resampling.LANCZOS)
        editorial = ImageEnhance.Contrast(editorial).enhance(1.04)
        save_dual(editorial, "editorial-studio.webp", quality=85)
    if real_headphones.exists():
        hp = Image.open(real_headphones).convert("RGB").resize((900, 900), Image.Resampling.LANCZOS)
        save_dual(hp, "prod-headphones.webp", quality=86)
    if real_linen.exists():
        ln = Image.open(real_linen).convert("RGB").resize((900, 900), Image.Resampling.LANCZOS)
        save_dual(ln, "prod-linen.webp", quality=86)

    # 2. Generate cohesive studio product imagery for the remaining 12 items
    rendered: dict[str, Image.Image] = {}
    for kind in [
        "lamp",
        "keyboard",
        "carafe",
        "mugs",
        "pack",
        "sleeve",
        "tumbler",
        "candle",
        "wash",
        "incense",
        "digital-lighting",
        "digital-desk",
    ]:
        art = draw_product_art(kind)
        rendered[kind] = art
        save_dual(art, f"prod-{kind}.webp", quality=86)

    hp_img = Image.open(SF_OUT / "prod-headphones.webp").convert("RGB")
    ln_img = Image.open(SF_OUT / "prod-linen.webp").convert("RGB")

    # 3. Compose 3 bespoke theme Hero banners matching Atelier, Pulse, and Botanica palettes
    hero_atelier = compose_hero(1280, 800, "#FAF8F5", "#E8DFD2", "#FFFFFF", [rendered["carafe"], ln_img, rendered["sleeve"]], dark=False)
    save_dual(hero_atelier, "hero-atelier.webp", quality=86)

    hero_pulse = compose_hero(1280, 800, "#0B1220", "#172642", "#1D4ED8", [hp_img, rendered["keyboard"], rendered["lamp"]], dark=True)
    save_dual(hero_pulse, "hero-pulse.webp", quality=86)

    hero_botanica = compose_hero(1280, 800, "#F4F5F0", "#DCE3D5", "#FFFFFF", [rendered["wash"], rendered["candle"], rendered["mugs"]], dark=False)
    save_dual(hero_botanica, "hero-botanica.webp", quality=86)

    # 4. Compose 5 clean Collection covers (800x480)
    save_dual(compose_hero(800, 480, "#F4F6F9", "#DCE3EC", "#FFFFFF", [hp_img, rendered["keyboard"], rendered["lamp"]]), "cat-workspace.webp", quality=84)
    save_dual(compose_hero(800, 480, "#FAF8F5", "#EAE2D6", "#FFFFFF", [rendered["carafe"], rendered["mugs"], ln_img]), "cat-ceramics.webp", quality=84)
    save_dual(compose_hero(800, 480, "#F3F4F6", "#E2E5EA", "#FFFFFF", [rendered["pack"], rendered["sleeve"], rendered["tumbler"]]), "cat-carry.webp", quality=84)
    save_dual(compose_hero(800, 480, "#F4F5F0", "#DFE5D8", "#FFFFFF", [rendered["candle"], rendered["wash"], rendered["incense"]]), "cat-wellness.webp", quality=84)
    save_dual(compose_hero(800, 480, "#EEF2F7", "#DBE4F0", "#FFFFFF", [rendered["digital-lighting"], rendered["digital-desk"], rendered["lamp"]]), "cat-digital.webp", quality=84)

    files = sorted(SF_OUT.glob("*.webp"))
    total_kb = sum(f.stat().st_size for f in files) / 1024
    print(f"DEMO_MEDIA_GENERATED: count={len(files)}, total_size={total_kb:.1f}KB -> {SF_OUT}")


if __name__ == "__main__":
    main()
