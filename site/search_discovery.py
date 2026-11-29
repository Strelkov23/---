"""Search discovery metadata for canonical, public static pages."""
from html import escape, unescape
from pathlib import Path
import re
from urllib.parse import urlsplit
import xml.etree.ElementTree as ET
import navigation

BASE = "https://strelkov23.github.io/---/"
BRAND = "Экономический обзор России"
PRIVATE_TOOLS = {"search.html", "desk.html", "404.html"}
HOME_DESCRIPTION = ("Экономика России: статистика ВВП, инфляции, промышленности, "
                    "регионов и предприятий, экономический архив, аналитические расчёты и ИИ-помощник.")
NS = "http://www.sitemaps.org/schemas/sitemap/0.9"

def canonical(name):
    if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_.-]*\.html", name):
        raise ValueError("Invalid public route")
    return BASE if name == "index.html" else BASE + name

def plain(value):
    return re.sub(r"\s+", " ", unescape(re.sub(r"<[^>]+>", "", value))).strip()

def description(name, title, body):
    if name == "index.html":
        return HOME_DESCRIPTION
    for key, label, note, items in navigation.GROUPS:
        if name == key + ".html":
            return plain(note) + " — " + BRAND + "."
        for href, _, desc in items:
            if href == name:
                return plain(desc) + " — " + BRAND + "."
    # Use a visible introductory paragraph, not hidden technical metadata.
    h = re.search(r"<h1\b[^>]*>.*?</h1>", body, re.S|re.I)
    p = re.search(r"<p\b[^>]*>(.*?)</p>", body[h.end():] if h else body, re.S|re.I)
    intro = plain(p.group(1)) if p else ""
    if len(intro) >= 35:
        return intro[:200].rsplit(" ", 1)[0] + "…" if len(intro) > 200 else intro
    return plain(title) + " — " + BRAND + ": данные, источники и инструменты анализа."

def server_chat_meta(raw):
    """Only operator-configured HTTPS endpoint; no secrets in public HTML."""
    value = raw.strip()
    if not value:
        return ""
    if len(value) > 300 or re.search(r"[\s\\?#<>\x00-\x1f\x7f]", value):
        raise ValueError("Invalid ECONOMIC_AI_SERVER_URL")
    url = urlsplit(value)
    if (url.scheme != "https" or not url.hostname or url.username is not None
            or url.password is not None or url.path != "/v1/chat"
            or url.query or url.fragment):
        raise ValueError("Invalid ECONOMIC_AI_SERVER_URL")
    # Accessing port validates its syntax/range.
    _ = url.port
    return '<meta name="economic-ai-server" content="' + escape(value, quote=True) + '">'

def server_search_meta(raw):
    """Match the browser's SearXNG HTTPS endpoint constraints."""
    value = raw.strip()
    if not value:
        return ""
    m = re.fullmatch(r"https://([a-zA-Z0-9.-]+)(/(?:[a-zA-Z0-9_-]+/)*search)/?", value)
    if not m or len(value) > 300:
        raise ValueError("Invalid ECONOMIC_AI_SEARCH_URL")
    host = m.group(1).lower()
    parts = host.split(".")
    if (len(host) > 253 or len(parts) < 2 or
            any(not re.fullmatch(r"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?", p) for p in parts)
            or not re.fullmatch(r"[a-z]{2,63}", parts[-1])
            or parts[-1] in {"localhost","local","internal","test","invalid","example","onion","lan","home"}):
        raise ValueError("Invalid ECONOMIC_AI_SEARCH_URL")
    return '<meta name="economic-ai-search-server" content="' + escape("https://" + host + m.group(2), quote=True) + '">'


def verification_meta(yandex="", google=""):
    tags = []
    for name, value in (("yandex-verification", yandex), ("google-site-verification", google)):
        value = value.strip()
        if not value:
            continue
        if not re.fullmatch(r"[A-Za-z0-9_-]{1,256}", value):
            raise ValueError("Invalid search verification token")
        tags.append('<meta name="' + name + '" content="' + escape(value, quote=True) + '">')
    return "".join(tags)

def metadata(name, title, body):
    url = canonical(name)
    desc = description(name, title, body)
    full_title = ("Экономика России — статистика, анализ и ИИ" if name == "index.html"
                  else plain(title) + " | " + BRAND)
    def attr(value):
        return escape(value, quote=True)
    robots = "noindex,follow" if name in PRIVATE_TOOLS else "index,follow"
    return {
        "title": attr(full_title),
        "head": (
            '<meta name="description" content="' + attr(desc) + '">'
            '<meta name="robots" content="' + robots + '">'
            '<link rel="canonical" href="' + attr(url) + '">'
            '<link rel="icon" type="image/svg+xml" sizes="any" href="favicon.svg">'
            '<meta property="og:type" content="website">'
            '<meta property="og:locale" content="ru_RU">'
            '<meta property="og:site_name" content="' + attr(BRAND) + '">'
            '<meta property="og:title" content="' + attr(full_title) + '">'
            '<meta property="og:description" content="' + attr(desc) + '">'
            '<meta property="og:url" content="' + attr(url) + '">'
        )
    }

def publish(out, pages):
    out = Path(out)
    ET.register_namespace("", NS)
    root = ET.Element("{" + NS + "}urlset")
    urls = sorted({canonical(name) for name in pages if name not in PRIVATE_TOOLS and (out/name).is_file()})
    if BASE not in urls:
        raise ValueError("Missing canonical home page")
    for url in urls:
        item = ET.SubElement(root, "{" + NS + "}url")
        ET.SubElement(item, "{" + NS + "}loc").text = url
    ET.ElementTree(root).write(out/"sitemap.xml", encoding="utf-8", xml_declaration=True)
    # A path-level robots.txt on github.io is not authoritative. This file is
    # useful after moving to a root-hosted custom domain; submit sitemap directly now.
    (out/"robots.txt").write_text("User-agent: *\nAllow: /\nSitemap: " + BASE + "sitemap.xml\n", encoding="utf-8")
