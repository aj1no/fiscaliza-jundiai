"""Reduz os icones de public/icones/*.png (1024px) para public/icones/96/ (96x96, com alpha).
Roda manualmente: python scripts/reduzir-icones.py (nao entra no build)."""
from pathlib import Path
from PIL import Image

base = Path(__file__).resolve().parent.parent / "public" / "icones"
destino = base / "96"
destino.mkdir(exist_ok=True)
for arq in sorted(base.glob("*.png")):
    with Image.open(arq) as img:
        img.convert("RGBA").resize((96, 96), Image.LANCZOS).save(destino / arq.name, optimize=True)
    print(arq.name)
