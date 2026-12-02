"""Deterministic Playwright layout, overflow, CSP/console, and interaction audit for site/."""

from __future__ import annotations

import functools
import http.server
import socketserver
import threading
from pathlib import Path

from playwright.sync_api import sync_playwright

VIEWPORTS = [(1440, 900), (1024, 768), (768, 1024), (390, 844)]
ROUTES = ["/", "/news/", "/privacy/", "/terms/"]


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
                csp_errors: list[str] = []
                page.on("pageerror", lambda err: csp_errors.append(str(err)))
                page.on(
                    "console",
                    lambda msg: csp_errors.append(msg.text)
                    if msg.type == "error" and "Content Security Policy" in msg.text
                    else None,
                )

                for route in ROUTES:
                    page.goto(f"{base_url}{route}", wait_until="networkidle")
                    page.wait_for_timeout(480)
                    overflow = page.evaluate(
                        "document.documentElement.scrollWidth - document.documentElement.clientWidth"
                    )
                    assert overflow == 0, f"Horizontal overflow {overflow}px on {route} at {width}x{height}"

                    if route == "/" and width in {1440, 390}:
                        page.click('.slip-tab[data-exhibit="costco"]')
                        title_after = page.text_content("[data-field='title']") or ""
                        assert "$1.50 Hot Dog" in title_after, f"Tab click did not update receipt: {title_after}"
                        page.click('.slip-tab[data-exhibit="cards"]')
                        page.screenshot(path=str(out_dir / f"home_{width}.png"), full_page=width == 390)

                    if route == "/news/" and width in {1440, 390}:
                        page.click('.filter-btn[data-filter="fintech"]')
                        page.fill("#wire-search", "Starbucks")
                        body_text = page.text_content("#news-wire-body") or ""
                        assert "Starbucks" in body_text, "News wire filter/search failed"
                        page.fill("#wire-search", "")
                        page.click('.filter-btn[data-filter="all"]')
                        page.screenshot(path=str(out_dir / f"news_{width}.png"), full_page=False)

                assert not csp_errors, f"Page/CSP errors at {width}x{height}: {csp_errors}"
                page.close()
            browser.close()
        print(f"PASS: Zero overflow, zero CSP errors across {len(ROUTES)} routes x {len(VIEWPORTS)} viewports.")
    finally:
        httpd.shutdown()


if __name__ == "__main__":
    main()
