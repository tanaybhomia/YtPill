const ext =
  typeof browser !== "undefined"
    ? browser
    : typeof chrome !== "undefined"
      ? chrome
      : null;

const YTM_PILL_CLASS = "ytm-pill";
const YTM_FLEX_CLASS = "ytm-flex-item";
const YTM_ICON_CLASS = "ytm-svg-icon";
const STYLE_ID = "ytm-pill-styles";

const EXCLUDED_ANCESTOR_SELECTOR = [
  "header",
  "nav",
  "footer",
  ".review",
  ".userReview",
  ".criticReview",
  ".comment",
  "#comments",
  ".trackList",
  ".albumTracks",
  ".relatedAlbums",
  ".similarAlbums",
].join(", ");

const PREFERRED_HOSTS = [
  "open.spotify.com",
  "spotify.com",
  "music.apple.com",
  "itunes.apple.com",
  "tidal.com",
  "listen.tidal.com",
  "deezer.com",
  "qobuz.com",
  "bandcamp.com",
  "soundcloud.com",
  "music.amazon.",
  "amazon.",
  "youtube.com",
  "youtu.be",
];

function isAndroidDevice() {
  return /android/i.test(navigator.userAgent);
}

/**
 * Extracts structured album metadata (artist, album, release year, format, query)
 * from JSON-LD, AOTY DOM headers/details, or document.title fallback.
 */
function getAlbumMetadata() {
  let artist = "";
  let album = "";
  let year = "";
  let format = "";

  const jsonLdScripts = document.querySelectorAll(
    'script[type="application/ld+json"]',
  );
  for (const script of jsonLdScripts) {
    try {
      const data = JSON.parse(script.textContent || "");
      const entries = Array.isArray(data) ? data : [data];
      for (const entry of entries) {
        if (entry?.["@type"] === "MusicAlbum" && entry.name) {
          const rawArtist = Array.isArray(entry.byArtist)
            ? entry.byArtist.map((a) => a?.name).filter(Boolean).join(" ")
            : entry.byArtist?.name || "";
          album = String(entry.name).trim();
          artist = String(rawArtist).trim();
          const dateMatch = String(entry.datePublished || "").match(/\b(19|20)\d{2}\b/);
          if (dateMatch) year = dateMatch[0];
          break;
        }
      }
      if (album) break;
    } catch {
      // Ignore malformed JSON-LD blocks and continue to DOM fallback.
    }
  }

  if (!album || !artist) {
    const artistEl = document.querySelector(
      '.albumHeadline .artist a, .albumHeadline .artist, [itemprop="byArtist"] a, [itemprop="byArtist"], .artist a',
    );
    const albumEl = document.querySelector(
      '.albumHeadline .albumTitle, h1.albumTitle, [itemprop="name"].albumTitle, .albumTitle',
    );
    if (!artist) artist = artistEl?.textContent?.trim() || "";
    if (!album) album = albumEl?.textContent?.trim() || "";
  }

  for (const row of document.querySelectorAll(".detailRow")) {
    const text = row.textContent || "";
    if (!year && /Release Date/i.test(text)) {
      const match = text.match(/\b(19|20)\d{2}\b/);
      if (match) year = match[0];
    }
    if (!format && /\/\s*Format/i.test(text)) {
      format = text.replace(/\/\s*Format.*/i, "").trim();
    }
  }

  let query = "";
  if (album) {
    query =
      artist && !/^various artists$/i.test(artist)
        ? `${artist} ${album}`
        : album;
  } else {
    query = document.title
      .replace(/\s*-\s*(?:Reviews\s*-\s*)?Album of the Year\s*$/i, "")
      .replace(/\s+-\s+/g, " ")
      .trim();
  }

  return {
    artist,
    album: album || query,
    year,
    format,
    query: query.replace(/\s+/g, " ").trim() || document.title,
  };
}

function buildYouTubeMusicSearchUrl(query) {
  return `https://music.youtube.com/search?q=${encodeURIComponent(query)}`;
}

function getHostPriority(anchor) {
  if (!anchor?.href) return -1;
  let hostname;
  try {
    hostname = new URL(anchor.href, window.location.origin).hostname.toLowerCase();
  } catch {
    return -1;
  }
  if (hostname.includes("music.youtube.com")) return -1;
  return PREFERRED_HOSTS.findIndex((host) => hostname.includes(host));
}

/**
 * Creates an inline SVG using AOTY's native .svgIcon class and ytmsymbolic.png
 * proportions, inheriting currentColor across light, dark, hover, and active states.
 */
function createYouTubeMusicSvg() {
  const svgNS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(svgNS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  svg.classList.add("svgIcon", YTM_ICON_CLASS);

  const path = document.createElementNS(svgNS, "path");
  path.setAttribute("fill", "currentColor");
  path.setAttribute("fill-rule", "evenodd");
  path.setAttribute(
    "d",
    [
      "M12 1a11 11 0 1 0 0 22 11 11 0 0 0 0-22z",
      "M12 5a7 7 0 1 0 0 14 7 7 0 0 0 0-14z",
      "M12 6a6 6 0 1 0 0 12 6 6 0 0 0 0-12z",
      "M10 9.15a.4.4 0 0 1 .6-.35l4.9 2.85a.4.4 0 0 1 0 .7l-4.9 2.85a.4.4 0 0 1-.6-.35z",
    ].join(" "),
  );

  svg.appendChild(path);
  return svg;
}

/**
 * Builds AOTY's exact native streaming button hierarchy:
 * <div class="albumLinksFlex"><a ...><div class="albumButton ytMusic">...</div></a></div>
 */
function createNativeAlbumLinkItem(href, includeFlexWrapper) {
  const anchor = document.createElement("a");
  anchor.className = YTM_PILL_CLASS;
  anchor.href = href;
  anchor.rel = "nofollow noopener noreferrer";
  anchor.title = "YT Music";
  anchor.setAttribute("aria-label", "Listen on YT Music");

  if (!isAndroidDevice()) {
    anchor.target = "_blank";
  }

  const button = document.createElement("div");
  button.className = "albumButton ytMusic";

  const svg = createYouTubeMusicSvg();
  const fullLabel = document.createElement("span");
  fullLabel.className = "ytm-label-full";
  fullLabel.textContent = "YT Music";

  const compactLabel = document.createElement("span");
  compactLabel.className = "ytm-label-compact";
  compactLabel.textContent = "YTM";

  button.appendChild(svg);
  button.appendChild(fullLabel);
  button.appendChild(compactLabel);
  anchor.appendChild(button);

  if (!includeFlexWrapper) {
    return anchor;
  }

  const flexWrapper = document.createElement("div");
  flexWrapper.className = `albumLinksFlex ${YTM_FLEX_CLASS}`;
  flexWrapper.appendChild(anchor);
  return flexWrapper;
}

function findBestAnchorInScope(scope) {
  const candidates = [];
  const anchors = scope.querySelectorAll('a[href^="http"]');

  for (const anchor of anchors) {
    if (anchor.classList.contains(YTM_PILL_CLASS)) continue;
    if (anchor.closest(EXCLUDED_ANCESTOR_SELECTOR)) continue;
    const priority = getHostPriority(anchor);
    if (priority === -1) continue;
    candidates.push({ anchor, priority });
  }

  if (candidates.length === 0) return null;
  candidates.sort((a, b) => a.priority - b.priority);
  return candidates[0].anchor;
}

function injectIntoBuySection(buySection, href) {
  if (
    buySection.querySelector(
      `.${YTM_PILL_CLASS}, a[href*="music.youtube.com"]`,
    )
  ) {
    return;
  }

  const bestAnchor = findBestAnchorInScope(buySection);
  const firstRow = buySection.querySelector(".albumLinks");

  if (bestAnchor) {
    const flexWrapper = bestAnchor.closest(".albumLinksFlex");
    if (flexWrapper && flexWrapper.parentElement) {
      const item = createNativeAlbumLinkItem(href, true);
      flexWrapper.parentElement.insertBefore(item, flexWrapper.nextSibling);
      return;
    }

    if (firstRow) {
      const item = createNativeAlbumLinkItem(href, true);
      firstRow.appendChild(item);
      return;
    }

    const item = createNativeAlbumLinkItem(href, false);
    bestAnchor.parentElement.insertBefore(item, bestAnchor.nextSibling);
    return;
  }

  if (firstRow) {
    firstRow.appendChild(createNativeAlbumLinkItem(href, true));
  }
}

let resolvedDirectUrlPromise = null;
let resolvedDirectUrl = null;

function requestDirectAlbumUrl(meta) {
  if (resolvedDirectUrl) return Promise.resolve(resolvedDirectUrl);
  if (resolvedDirectUrlPromise) return resolvedDirectUrlPromise;
  if (!ext?.runtime?.sendMessage) return Promise.resolve(null);

  resolvedDirectUrlPromise = new Promise((resolve) => {
    const handleResponse = (response) => {
      const url = response?.url || null;
      if (url) resolvedDirectUrl = url;
      resolve(url);
    };

    try {
      if (typeof browser !== "undefined" && browser?.runtime?.sendMessage) {
        browser.runtime
          .sendMessage({ type: "RESOLVE_YTM_ALBUM", meta })
          .then(handleResponse)
          .catch(() => resolve(null));
      } else {
        ext.runtime.sendMessage(
          { type: "RESOLVE_YTM_ALBUM", meta },
          (response) => {
            if (ext.runtime.lastError) {
              resolve(null);
              return;
            }
            handleResponse(response);
          },
        );
      }
    } catch {
      resolve(null);
    }
  });

  return resolvedDirectUrlPromise;
}

function addYouTubeMusicButtons() {
  const meta = getAlbumMetadata();
  const initialHref = resolvedDirectUrl || buildYouTubeMusicSearchUrl(meta.query);
  const buySections = document.querySelectorAll(".buyButtons");
  let injected = false;

  if (buySections.length > 0) {
    for (const section of buySections) {
      if (section.closest(EXCLUDED_ANCESTOR_SELECTOR)) continue;
      injectIntoBuySection(section, initialHref);
      injected = true;
    }
  } else {
    const thirdPartyContainers = document.querySelectorAll(".thirdPartyLinks");
    for (const container of thirdPartyContainers) {
      if (container.closest(EXCLUDED_ANCESTOR_SELECTOR)) continue;
      injectIntoBuySection(container, initialHref);
      injected = true;
    }
  }

  if (injected && !resolvedDirectUrl) {
    requestDirectAlbumUrl(meta).then((directUrl) => {
      if (!directUrl) return;
      for (const anchor of document.querySelectorAll(`a.${YTM_PILL_CLASS}`)) {
        anchor.href = directUrl;
        anchor.dataset.ytmResolved = "true";
      }
    });
  }
}

function injectStyles() {
  if (document.getElementById(STYLE_ID)) return;

  const style = document.createElement("style");
  style.id = STYLE_ID;
  style.textContent = `
    .albumButton.ytMusic {
      -webkit-tap-highlight-color: transparent;
    }

    .albumButton.ytMusic .svgIcon.${YTM_ICON_CLASS} {
      width: 16px;
      height: 16px;
      vertical-align: middle;
      margin-right: 5px;
      display: inline-block;
      pointer-events: none;
    }

    a.${YTM_PILL_CLASS}:hover,
    a.${YTM_PILL_CLASS}:focus-visible {
      text-decoration: none;
    }

    @media (hover: hover) and (pointer: fine) {
      .albumButton.ytMusic:hover,
      body.dark .albumButton.ytMusic:hover {
        background-color: #ff0000;
        color: #ffffff;
        border-color: #ff0000;
      }
    }

    .albumButton.ytMusic:active,
    body.dark .albumButton.ytMusic:active {
      background-color: #ff0000;
      color: #ffffff;
      border-color: #ff0000;
    }

    a.${YTM_PILL_CLASS}:focus-visible .albumButton.ytMusic {
      outline: 2px solid #ff0000;
      outline-offset: 1px;
    }

    .albumButton.ytMusic .ytm-label-compact {
      display: none;
    }

    @media screen and (min-width: 0) and (max-width: 1023px) {
      .albumLinks .albumLinksFlex.${YTM_FLEX_CLASS} {
        min-width: 0;
      }

      .albumButton.ytMusic {
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
    }

    @media screen and (max-width: 599px) {
      .albumLinks:has(> .albumLinksFlex:nth-child(5)) .albumButton.ytMusic .ytm-label-full {
        display: none;
      }

      .albumLinks:has(> .albumLinksFlex:nth-child(5)) .albumButton.ytMusic .ytm-label-compact {
        display: inline;
      }
    }
  `;
  (document.head || document.documentElement).appendChild(style);
}

let observerTimer = null;

function init() {
  injectStyles();
  addYouTubeMusicButtons();

  if (document.body && typeof MutationObserver !== "undefined") {
    const observer = new MutationObserver((mutations) => {
      const relevant = mutations.some((m) =>
        Array.from(m.addedNodes).some(
          (node) =>
            node instanceof Element &&
            node.id !== STYLE_ID &&
            !node.classList?.contains(YTM_FLEX_CLASS) &&
            !node.classList?.contains(YTM_PILL_CLASS) &&
            !node.querySelector?.(`.${YTM_PILL_CLASS}`),
        ),
      );
      if (!relevant) return;
      if (observerTimer) clearTimeout(observerTimer);
      observerTimer = setTimeout(() => {
        observerTimer = null;
        addYouTubeMusicButtons();
      }, 150);
    });
    observer.observe(document.body, { childList: true, subtree: true });
  }
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", init, { once: true });
} else {
  init();
}
