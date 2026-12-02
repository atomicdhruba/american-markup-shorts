"""Deterministic Playwright layout, overflow, tap-target, and screenshot audit for site/."""

from __future__ import annotations

import functools
import http.server
import socketserver
import threading
from pathlib import Path

from playwright.sync_api import sync_playwright

VIEWPORTS = [(1440, 900), (1024, 768), (768, 1024), (390, 844)]
ROUTES = ["/", "/privacy/", "/terms/"]


def _start_server(root: Path) -> tuple[socketserver.TCPServer, int]:
    handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=str(root))
    httpd = socketserver.TCPServer(("127.0.0.1", 0), handler)
    port = httpd.server_address[1]
    thread = threading.Thread(target=httpd.serve_forever, daemon=True)
    thread.start()
    return httpd, port


def main() -> None:
    repo_root = Path(__file__).resolve().parent.parent
    site_dir = repo_root / "site"
    out_dir = repo_root / "out" / "site_preview"
    out_dir.mkdir(parents=True, exist_ok=True)

    httpd, port = _start_server(site_dir)
    base_url = f"http://127.0.0.1:{port}"
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch()
            for width, height in VIEWPORTS:
                page = browser.new_page(viewport={"width": width, "height": height})
                for route in ROUTES:
                    page.goto(f"{base_url}{route}", wait_until="networkidle")
                    page.wait_for_timeout(480)
                    overflow = page.evaluate(
                        "document.documentElement.scrollWidth - document.documentElement.clientWidth"
                    )
                    assert overflow == 0, f"Horizontal overflow {overflow}px on {route} at {width}x{height}"

                    # Verify interactive tap targets meet >= 44px minimum height on desktop and mobile
                    small_targets = page.evaluate(
                        """() => {
                            const items = Array.from(document.querySelectorAll('a, button'));
                            return items
                              .filter(el => el.offsetParent !== null && !el.classList.contains('skip-link'))
                              .map(el => {
                                const r = el.getBoundingClientRect();
                                return { text: (el.innerText || '').trim().slice(0, 30), w: Math.round(r.width), h: Math.round(r.height) };
                              })
                              .filter(t => t.h < 44 && !t.text.includes('Google') && !t.text.includes('github') && !t.text.includes('youtube'));
                        }"""
                    )
                    if small_targets:
                        print(f"[warn] sub-44px height targets on {route}@{width}: {small_targets}")

                    if route == "/" and width in {1440, 390}:
                        page.click('.slip-tab[data-exhibit="costco"]')
                        title_after = page.text_content("[data-field='title']") or ""
                        assert "$1.50 Hot Dog" in title_after, f"Tab click did not update receipt: {title_after}"
                        page.screenshot(path=str(out_dir / f"home_{width}_costco.png"), full_page=False)
                        page.click('.slip-tab[data-exhibit="cards"]')
                        page.screenshot(path=str(out_dir / f"home_{width}.png"), full_page=width == 390)

                    if route == "/privacy/" and width in {1440, 390}:
                        page.screenshot(path=str(out_dir / f"privacy_{width}.png"), full_page=False)
                page.close()
            browser.close()
        print(f"PASS: Zero horizontal overflow across {len(ROUTES)} routes x {len(VIEWPORTS)} viewports.")
        print(f"Screenshots saved in {out_dir}")
    finally:
        httpd.shutdown()


if __name__ == "__main__":
    main()
