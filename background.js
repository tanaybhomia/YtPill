const ext = typeof browser !== "undefined" ? browser : chrome;

const ANDROID_YTM_UA_RULE_ID = 1;
const YTM_API_ORIGIN_RULE_ID = 2;
const DESKTOP_FIREFOX_UA =
  "Mozilla/5.0 (X11; Linux x86_64; rv:134.0) Gecko/20100101 Firefox/134.0";

const YTM_SEARCH_API = "https://music.youtube.com/youtubei/v1/search";
const YTM_SEARCH_HTML = "https://music.youtube.com/search";
const YTM_ALBUMS_PARAMS = "EgWKAQIYAWoKEAMQBBAJEAoQBQ%3D%3D";
const CACHE_TTL_MS = 10 * 60 * 1000;
const MAX_CACHE_ENTRIES = 100;

const resolutionCache = new Map();

function getPlatformInfo() {
  return new Promise((resolve) => {
    if (!ext?.runtime?.getPlatformInfo) {
      resolve({ os: "unknown" });
      return;
    }
    try {
      const maybePromise = ext.runtime.getPlatformInfo((info) => {
        resolve(info || { os: "unknown" });
      });
      if (maybePromise && typeof maybePromise.then === "function") {
        maybePromise.then(resolve).catch(() => resolve({ os: "unknown" }));
      }
    } catch {
      resolve({ os: "unknown" });
    }
  });
}

function updateDynamicRules(options) {
  return new Promise((resolve) => {
    if (!ext?.declarativeNetRequest?.updateDynamicRules) {
      resolve();
      return;
    }
    try {
      const maybePromise = ext.declarativeNetRequest.updateDynamicRules(
        options,
        () => resolve(),
      );
      if (maybePromise && typeof maybePromise.then === "function") {
        maybePromise.then(resolve).catch(() => resolve());
      }
    } catch {
      resolve();
    }
  });
}

/**
 * Configures declarativeNetRequest rules for music.youtube.com:
 * 1. On Android, overrides mobile UA on page navigations to avoid the
 *    "Your browser is deprecated" block when not handed off to the native app.
 * 2. On youtubei API calls from the extension, ensures Origin/Referer match
 *    music.youtube.com so YouTube Music does not reject extension requests.
 */
async function syncNetworkRules() {
  const platform = await getPlatformInfo();
  const addRules = [
    {
      id: YTM_API_ORIGIN_RULE_ID,
      priority: 1,
      action: {
        type: "modifyHeaders",
        requestHeaders: [
          {
            header: "Origin",
            operation: "set",
            value: "https://music.youtube.com",
          },
          {
            header: "Referer",
            operation: "set",
            value: "https://music.youtube.com/",
          },
        ],
      },
      condition: {
        urlFilter: "||music.youtube.com/youtubei/",
        resourceTypes: ["xmlhttprequest"],
      },
    },
  ];

  if (platform?.os === "android") {
    addRules.push({
      id: ANDROID_YTM_UA_RULE_ID,
      priority: 1,
      action: {
        type: "modifyHeaders",
        requestHeaders: [
          {
            header: "User-Agent",
            operation: "set",
            value: DESKTOP_FIREFOX_UA,
          },
        ],
      },
      condition: {
        urlFilter: "||music.youtube.com/",
        resourceTypes: ["main_frame", "sub_frame"],
      },
    });
  }

  await updateDynamicRules({
    removeRuleIds: [ANDROID_YTM_UA_RULE_ID, YTM_API_ORIGIN_RULE_ID],
    addRules,
  });
}

function normalizeText(value) {
  return String(value || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/['’`]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function stripEditionSuffix(value) {
  return String(value || "")
    .replace(
      /\s*[\(\[]\s*(?:deluxe|expanded|super\s+deluxe|explicit|clean|remaster(?:ed)?(?:\s+\d{4})?|anniversary(?:\s+edition)?|bonus\s+track(?:\s+version)?|special\s+edition|complete\s+edition)[^\)\]]*[\)\]]/gi,
      "",
    )
    .trim();
}

function runsToText(runs) {
  if (!Array.isArray(runs)) return "";
  return runs.map((r) => r?.text || "").join("").trim();
}

function parseSubtitleRuns(runs) {
  const parts = (Array.isArray(runs) ? runs : [])
    .map((r) => (r?.text || "").trim())
    .filter((t) => t && t !== "•" && t !== "·");

  let typeText = "";
  let year = "";
  const artistParts = [];

  for (const part of parts) {
    if (!typeText && /^(?:album|ep|single)$/i.test(part)) {
      typeText = part.toLowerCase();
    } else if (!year && /^\d{4}$/.test(part)) {
      year = part;
    } else {
      artistParts.push(part);
    }
  }

  return {
    type: typeText,
    year,
    artist: artistParts.join(" "),
  };
}

function parseListItemCandidate(renderer) {
  if (!renderer) return null;

  const endpoint = renderer.navigationEndpoint?.browseEndpoint;
  const pageType =
    endpoint?.browseEndpointContextSupportedConfigs
      ?.browseEndpointContextMusicConfig?.pageType || "";
  const browseId = endpoint?.browseId || "";

  if (
    pageType &&
    pageType !== "MUSIC_PAGE_TYPE_ALBUM"
  ) {
    return null;
  }
  if (!pageType && browseId && !browseId.startsWith("MPREb_")) {
    return null;
  }

  const playlistId =
    renderer.overlay?.musicItemThumbnailOverlayRenderer?.content
      ?.musicPlayButtonRenderer?.playNavigationEndpoint?.watchPlaylistEndpoint
      ?.playlistId || "";

  if (!browseId && !playlistId) return null;

  const flexCols = renderer.flexColumns || [];
  const title = runsToText(
    flexCols[0]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs,
  );
  const sub = parseSubtitleRuns(
    flexCols[1]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs,
  );

  if (!sub.type && !browseId.startsWith("MPREb_")) return null;

  return {
    title,
    artist: sub.artist,
    type: sub.type,
    year: sub.year,
    browseId,
    playlistId,
  };
}

function parseCardShelfCandidate(card) {
  if (!card) return null;

  const endpoint =
    card.onTap?.browseEndpoint ||
    card.title?.runs?.[0]?.navigationEndpoint?.browseEndpoint;
  const pageType =
    endpoint?.browseEndpointContextSupportedConfigs
      ?.browseEndpointContextMusicConfig?.pageType || "";
  const browseId = endpoint?.browseId || "";

  if (
    pageType &&
    pageType !== "MUSIC_PAGE_TYPE_ALBUM"
  ) {
    return null;
  }
  if (!browseId.startsWith("MPREb_")) return null;

  const playlistId =
    card.thumbnailOverlay?.musicItemThumbnailOverlayRenderer?.content
      ?.musicPlayButtonRenderer?.playNavigationEndpoint?.watchPlaylistEndpoint
      ?.playlistId ||
    card.buttons?.[0]?.buttonRenderer?.command?.watchPlaylistEndpoint
      ?.playlistId ||
    card.buttons?.[1]?.buttonRenderer?.command?.watchPlaylistEndpoint
      ?.playlistId ||
    "";

  const title = runsToText(card.title?.runs);
  const sub = parseSubtitleRuns(card.subtitle?.runs);

  return {
    title,
    artist: sub.artist,
    type: sub.type || "album",
    year: sub.year,
    browseId,
    playlistId,
  };
}

function extractCandidates(data) {
  const sections =
    data?.contents?.tabbedSearchResultsRenderer?.tabs?.[0]?.tabRenderer?.content
      ?.sectionListRenderer?.contents || [];

  const candidates = [];
  for (const section of sections) {
    if (section?.musicCardShelfRenderer) {
      const cardCand = parseCardShelfCandidate(section.musicCardShelfRenderer);
      if (cardCand) candidates.push(cardCand);
    }

    const shelfItems = section?.musicShelfRenderer?.contents || [];
    for (const item of shelfItems) {
      const cand = parseListItemCandidate(item?.musicResponsiveListItemRenderer);
      if (cand) candidates.push(cand);
    }

    const itemSectionItems = section?.itemSectionRenderer?.contents || [];
    for (const item of itemSectionItems) {
      const cand = parseListItemCandidate(item?.musicResponsiveListItemRenderer);
      if (cand) candidates.push(cand);
    }
  }
  return candidates;
}

function scoreTitleMatch(candidateTitle, targetAlbum) {
  const normCand = normalizeText(candidateTitle);
  const normTarget = normalizeText(targetAlbum);
  if (!normCand || !normTarget) return -1;

  if (normCand === normTarget) return 60;

  const baseCand = normalizeText(stripEditionSuffix(candidateTitle));
  const baseTarget = normalizeText(stripEditionSuffix(targetAlbum));
  if (baseCand && baseTarget && baseCand === baseTarget) return 48;

  if (normCand.includes(normTarget) || normTarget.includes(normCand)) {
    return 24;
  }
  return -1;
}

function scoreArtistMatch(candidateArtist, targetArtist) {
  if (!targetArtist || /^various artists$/i.test(targetArtist.trim())) {
    return 20;
  }

  const normCand = normalizeText(candidateArtist);
  const normTarget = normalizeText(targetArtist);
  if (!normCand || !normTarget) return 0;

  if (normCand === normTarget) return 50;
  if (normCand.includes(normTarget) || normTarget.includes(normCand)) {
    return 35;
  }

  const candTokens = new Set(normCand.split(" "));
  const targetTokens = normTarget.split(" ").filter(Boolean);
  const overlap = targetTokens.filter((t) => candTokens.has(t)).length;
  if (overlap > 0 && overlap >= Math.ceil(targetTokens.length / 2)) {
    return 20;
  }
  return -50;
}

function pickBestAlbumMatch(candidates, meta) {
  let best = null;
  let bestScore = -Infinity;

  for (const cand of candidates) {
    const titleScore = scoreTitleMatch(cand.title, meta.album);
    if (titleScore < 0) continue;

    const artistScore = scoreArtistMatch(cand.artist, meta.artist);
    if (artistScore < 0) continue;

    let score = titleScore + artistScore;

    if (meta.year && cand.year) {
      const diff = Math.abs(Number(meta.year) - Number(cand.year));
      if (diff === 0) score += 15;
      else if (diff === 1) score += 5;
    }

    if (meta.format && cand.type) {
      const fmt = meta.format.toLowerCase();
      if (
        (fmt === "lp" && cand.type === "album") ||
        (fmt === "ep" && cand.type === "ep") ||
        (fmt === "single" && cand.type === "single")
      ) {
        score += 5;
      }
    }

    if (score > bestScore) {
      bestScore = score;
      best = cand;
    }
  }

  const minRequired =
    !meta.artist || /^various artists$/i.test(meta.artist.trim()) ? 60 : 70;
  if (!best || bestScore < minRequired) return null;

  if (best.playlistId) {
    return `https://music.youtube.com/playlist?list=${encodeURIComponent(best.playlistId)}`;
  }
  if (best.browseId) {
    return `https://music.youtube.com/browse/${encodeURIComponent(best.browseId)}`;
  }
  return null;
}

function decodeJsSingleQuotedJson(rawDataStr) {
  const unescaped = rawDataStr.replace(
    /\\(?:x([0-9a-fA-F]{2})|u([0-9a-fA-F]{4})|(.))/g,
    (_, hex, uni, ch) => {
      if (hex) return String.fromCharCode(parseInt(hex, 16));
      if (uni) return String.fromCharCode(parseInt(uni, 16));
      if (ch === "/" || ch === "'" || ch === "\\") return ch;
      return `\\${ch}`;
    },
  );
  return JSON.parse(unescaped);
}

function extractQuotedDataLiteral(html, startPos) {
  const dataMarker = html.indexOf("data:", startPos);
  if (dataMarker === -1) return null;

  let i = dataMarker + 5;
  while (i < html.length && /\s/.test(html[i])) i++;
  const quote = html[i];
  if (quote !== "'" && quote !== '"') return null;

  i++;
  const contentStart = i;
  while (i < html.length) {
    const ch = html[i];
    if (ch === "\\") {
      i += 2;
      continue;
    }
    if (ch === quote) {
      return html.slice(contentStart, i);
    }
    i++;
  }
  return null;
}

function parseSearchInitialDataFromHtml(html) {
  const markerRegex = /initialData\.push\(\{\s*path:\s*['"]\\?\/search['"]/g;
  let match;
  while ((match = markerRegex.exec(html)) !== null) {
    const rawData = extractQuotedDataLiteral(html, match.index);
    if (!rawData) continue;
    try {
      return decodeJsSingleQuotedJson(rawData);
    } catch {
      // Continue trying any subsequent initialData blocks.
    }
  }
  return null;
}

async function fetchAlbumSearchViaApi(query) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 6000);
  try {
    const res = await fetch(YTM_SEARCH_API, {
      method: "POST",
      credentials: "omit",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        context: {
          client: {
            clientName: "WEB_REMIX",
            clientVersion: "1.20240101.01.00",
          },
        },
        query,
        params: YTM_ALBUMS_PARAMS,
      }),
      signal: controller.signal,
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

async function fetchAlbumSearchViaHtml(query) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 6000);
  try {
    const res = await fetch(
      `${YTM_SEARCH_HTML}?q=${encodeURIComponent(query)}`,
      {
        method: "GET",
        credentials: "omit",
        signal: controller.signal,
      },
    );
    if (!res.ok) return null;
    const html = await res.text();
    return parseSearchInitialDataFromHtml(html);
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

function hasMusicHostPermission() {
  return new Promise((resolve) => {
    if (!ext?.permissions?.contains) {
      resolve(true);
      return;
    }
    try {
      const maybePromise = ext.permissions.contains(
        { origins: ["*://music.youtube.com/*"] },
        (granted) => resolve(Boolean(granted)),
      );
      if (maybePromise && typeof maybePromise.then === "function") {
        maybePromise.then((g) => resolve(Boolean(g))).catch(() => resolve(true));
      }
    } catch {
      resolve(true);
    }
  });
}

async function resolveDirectAlbumUrl(meta) {
  const query = (meta?.query || "").trim();
  if (!query) return null;

  if (!(await hasMusicHostPermission())) {
    return null;
  }

  const cacheKey = `${normalizeText(meta.artist)}|${normalizeText(meta.album)}|${meta.year || ""}`;
  const cached = resolutionCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < CACHE_TTL_MS) {
    return cached.url;
  }

  const targetMeta = {
    artist: meta.artist || "",
    album: meta.album || query,
    year: meta.year || "",
    format: meta.format || "",
  };

  let candidates = [];
  const apiData = await fetchAlbumSearchViaApi(query);
  if (apiData) {
    candidates = extractCandidates(apiData);
  }

  if (candidates.length === 0) {
    const htmlData = await fetchAlbumSearchViaHtml(query);
    if (htmlData) {
      candidates = extractCandidates(htmlData);
    }
  }

  const resolvedUrl = pickBestAlbumMatch(candidates, targetMeta);

  if (resolutionCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = resolutionCache.keys().next().value;
    if (oldestKey !== undefined) resolutionCache.delete(oldestKey);
  }
  resolutionCache.set(cacheKey, { url: resolvedUrl, ts: Date.now() });
  return resolvedUrl;
}

ext.runtime.onMessage?.addListener((message, _sender, sendResponse) => {
  if (message?.type !== "RESOLVE_YTM_ALBUM") return false;

  if (typeof browser !== "undefined") {
    return resolveDirectAlbumUrl(message.meta)
      .then((url) => ({ url: url || null }))
      .catch(() => ({ url: null }));
  }

  resolveDirectAlbumUrl(message.meta)
    .then((url) => sendResponse({ url: url || null }))
    .catch(() => sendResponse({ url: null }));
  return true;
});

ext.runtime.onInstalled?.addListener(() => {
  syncNetworkRules();
});

ext.runtime.onStartup?.addListener(() => {
  syncNetworkRules();
});

syncNetworkRules();
