#!/usr/bin/env python3
"""Render the compact print pages (print/<slug>.html) to pdf/<slug>.pdf.

Each print page is a hand-curated, A4 version of a project page (see print/print.css).
Rendering uses a local headless Chrome/Chromium, so there are no Python dependencies.
A page may declare its page budget with <meta name="max-pages" content="2"> (default 1);
the build fails if a PDF comes out longer, so content never silently spills over.

Usage:
    python scripts/build_pdfs.py              # all print pages
    python scripts/build_pdfs.py botville ants
    python scripts/build_pdfs.py --chrome /path/to/chrome
"""

from __future__ import annotations

import argparse
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

SITE = Path(__file__).resolve().parent.parent
PRINT_DIR = SITE / "print"
PDF_DIR = SITE / "pdf"
CHROME_NAMES = ("google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "chrome", "msedge")
CHROME_PATHS = (
    Path("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"),
    Path("C:/Program Files/Google/Chrome/Application/chrome.exe"),
    Path("C:/Program Files (x86)/Google/Chrome/Application/chrome.exe"),
    Path("C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"),
)


def find_chrome(explicit: str | None) -> str:
    if explicit:
        return explicit
    for name in CHROME_NAMES:
        found = shutil.which(name)
        if found:
            return found
    for path in CHROME_PATHS:
        if path.exists():
            return str(path)
    sys.exit("No Chrome/Chromium found; pass --chrome PATH.")


def max_pages(html: Path) -> int:
    match = re.search(r'<meta\s+name="max-pages"\s+content="(\d+)"', html.read_text(encoding="utf-8"))
    return int(match.group(1)) if match else 1


def page_count(pdf: Path) -> int:
    return len(re.findall(rb"/Type\s*/Page(?!s)", pdf.read_bytes()))


def render(chrome: str, html: Path, pdf: Path, profile: Path) -> None:
    cmd = [
        chrome, "--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check",
        f"--user-data-dir={profile}", "--no-pdf-header-footer", "--virtual-time-budget=8000",
        f"--print-to-pdf={pdf}", html.resolve().as_uri(),
    ]
    subprocess.run(cmd, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=180)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("slugs", nargs="*", help="print pages to build (default: all)")
    parser.add_argument("--chrome", help="path to a Chrome/Chromium executable")
    args = parser.parse_args()

    pages = sorted(PRINT_DIR.glob("*.html"))
    if args.slugs:
        wanted = set(args.slugs)
        pages = [p for p in pages if p.stem in wanted]
        missing = wanted - {p.stem for p in pages}
        if missing:
            sys.exit(f"No print page for: {', '.join(sorted(missing))}")
    chrome = find_chrome(args.chrome)
    PDF_DIR.mkdir(exist_ok=True)

    failed = []
    with tempfile.TemporaryDirectory() as tmp:
        for html in pages:
            pdf = PDF_DIR / f"{html.stem}.pdf"
            render(chrome, html, pdf, Path(tmp) / "profile")
            n, limit = page_count(pdf), max_pages(html)
            status = "ok" if n <= limit else f"TOO LONG (limit {limit})"
            print(f"{pdf.relative_to(SITE)}: {n} page(s), {pdf.stat().st_size / 1e6:.2f} MB  {status}")
            if n > limit:
                failed.append(html.stem)
    if failed:
        print(f"Over the page budget: {', '.join(failed)}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
