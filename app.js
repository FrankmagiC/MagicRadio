const state = {
  stations: [],
  localStations: [],
  extraCatalog: null,
  directoryCache: new Map(),
  region: "Philippines",
  countryCode: "",
  genre: "all",
  band: "all",
  search: "",
  currentId: null,
  currentStreamIndex: 0,
  favorites: new Set(),
  history: [],
  presets: { FM: Array(6).fill(null), AM: Array(6).fill(null), Online: Array(6).fill(null) },
  streamLookups: new Set(),
  streamOverrides: {},
  activeView: "tuner",
  tunerBand: "FM",
  frequency: 98.3,
  sleepEndsAt: null,
  sleepInterval: null,
  requestId: 0,
  countryListUnavailable: false,
  hls: null,
};

const DIRECTORY_HOSTS = [
  "https://de1.api.radio-browser.info",
  "https://de2.api.radio-browser.info",
  "https://fi1.api.radio-browser.info",
  "https://nl1.api.radio-browser.info",
];
const stationGrid = document.querySelector("#stations");
const stationCount = document.querySelector("#station-count");
const searchInput = document.querySelector("#station-search");
const genreFilter = document.querySelector("#genre-filter");
const bandFilter = document.querySelector("#band-filter");
const countryFilter = document.querySelector("#country-filter");
const statusMessage = document.querySelector("#status");
const audioPlayer = document.querySelector("#audio-player");
const playerDock = document.querySelector(".player-dock");
const playerPlayButton = document.querySelector("#player-play");
const miniPlayerToggle = document.querySelector("#mini-player-toggle");
let pictureInPictureWindow = null;
let pictureInPictureControls = null;
const playerSeek = document.querySelector("#player-seek");
const seekCurrent = document.querySelector("#seek-current");
const seekEnd = document.querySelector("#seek-end");
const seekStatus = document.querySelector("#seek-status");
const receiver = document.querySelector(".receiver");
const frequencyDial = document.querySelector("#frequency-dial");
const frequencyReading = document.querySelector("#frequency-reading");
const frequencyUnit = document.querySelector("#frequency-unit");
const displayBand = document.querySelector("#display-band");
const displayStation = document.querySelector("#display-station");
const presetGrid = document.querySelector("#preset-grid");
const sleepTimer = document.querySelector("#sleep-timer");
const timerStatus = document.querySelector("#timer-status");
const timerAddButton = document.querySelector("#timer-add");
const volumeControl = document.querySelector("#player-volume");

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[char]);
}

function readFavorites() {
  try {
    const saved = JSON.parse(localStorage.getItem("open-signal-favorites") || "[]");
    return new Set(Array.isArray(saved) ? saved.filter((id) => typeof id === "string") : []);
  } catch (error) {
    throw new Error(`Saved favorites could not be loaded: ${error.message}`);
  }
}

function saveFavorites() {
  try {
    localStorage.setItem("open-signal-favorites", JSON.stringify([...state.favorites]));
  } catch (error) {
    throw new Error(`Favorites could not be saved in this browser: ${error.message}`);
  }
}

function readHistory() {
  try {
    const saved = JSON.parse(localStorage.getItem("openwave-history-v1") || "[]");
    return Array.isArray(saved)
      ? saved.filter((entry) => entry && typeof entry.id === "string" && Number.isFinite(entry.playedAt)
        && entry.station && entry.station.id === entry.id && typeof entry.station.name === "string"
        && typeof entry.station.country === "string" && typeof entry.station.stream === "string"
        && /^https?:\/\//i.test(entry.station.stream)).slice(0, 100)
      : [];
  } catch (error) {
    throw new Error(`Listening history could not be loaded: ${error.message}`);
  }
}

function saveHistory() {
  try {
    localStorage.setItem("openwave-history-v1", JSON.stringify(state.history.slice(0, 100)));
  } catch (error) {
    throw new Error(`Listening history could not be saved: ${error.message}`);
  }
}

function readPresets() {
  try {
    const saved = JSON.parse(localStorage.getItem("openwave-presets-v1") || "{}");
    return {
      FM: Array.from({ length: 6 }, (_, index) => Array.isArray(saved.FM) ? saved.FM[index] || null : null),
      AM: Array.from({ length: 6 }, (_, index) => Array.isArray(saved.AM) ? saved.AM[index] || null : null),
      Online: Array.from({ length: 6 }, (_, index) => Array.isArray(saved.Online) ? saved.Online[index] || null : null),
    };
  } catch (error) {
    throw new Error(`Saved presets could not be loaded: ${error.message}`);
  }
}

function savePresets() {
  try {
    localStorage.setItem("openwave-presets-v1", JSON.stringify(state.presets));
  } catch (error) {
    throw new Error(`Presets could not be saved: ${error.message}`);
  }
}

function readStreamOverrides() {
  try {
    const saved = JSON.parse(localStorage.getItem("openwave-stream-overrides-v1") || "{}");
    if (!saved || typeof saved !== "object" || Array.isArray(saved)) return {};
    return Object.fromEntries(Object.entries(saved)
      .filter(([, value]) => value && typeof value.stream === "string" && /^https?:\/\//i.test(value.stream))
      .map(([id, value]) => [id, {
        stream: value.stream,
        streamAlternates: Array.isArray(value.streamAlternates)
          ? value.streamAlternates.filter((url) => typeof url === "string" && /^https?:\/\//i.test(url))
          : [],
        homepage: typeof value.homepage === "string" ? value.homepage : "",
        genre: typeof value.genre === "string" ? value.genre : "Radio",
        codec: typeof value.codec === "string" ? value.codec : "Internet stream",
        bitrate: typeof value.bitrate === "string" ? value.bitrate : "Live",
        description: typeof value.description === "string" ? value.description : "Matched live stream from Radio Browser.",
      }]));
  } catch (error) {
    throw new Error(`Saved stream matches could not be loaded: ${error.message}`);
  }
}

function saveStreamOverrides() {
  try {
    localStorage.setItem("openwave-stream-overrides-v1", JSON.stringify(state.streamOverrides));
  } catch (error) {
    throw new Error(`Stream match could not be saved in this browser: ${error.message}`);
  }
}

function showStatus(message, kind = "") {
  statusMessage.textContent = message;
  statusMessage.className = `status${kind ? ` ${kind}` : ""}`;
}

function currentStation() {
  return state.stations.find((station) => station.id === state.currentId);
}

function renderGenres() {
  const selectedGenre = state.genre;
  const genres = [...new Set(state.stations.map((station) => station.genre))].sort((a, b) => a.localeCompare(b));
  genreFilter.innerHTML = `<option value="all">All genres</option>${genres.map((genre) => `<option value="${escapeHtml(genre)}">${escapeHtml(genre)}</option>`).join("")}`;
  genreFilter.value = genres.includes(selectedGenre) ? selectedGenre : "all";
  state.genre = genreFilter.value;
}

function stationIdentity(station) {
  if (!station.callsign || !station.band || station.frequency == null) return "";
  return [
    station.band,
    station.frequency,
    station.callsign,
    station.town || "",
    station.province || "",
  ].join("|").toLowerCase();
}

function normalizeStationName(value, stripNumbers = false) {
  let name = String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
  if (stripNumbers) name = name.replace(/\d+/g, "");
  return name.replace(/[^a-z0-9]/g, "");
}

function stationFromDirectory(item) {
  const country = item.country || "Unknown";
  const tags = typeof item.tags === "string" ? item.tags.split(",").map((tag) => tag.trim()).filter(Boolean) : [];
  return {
    id: `rb-${item.stationuuid || item.url || normalizeStationName(item.name)}`,
    name: String(item.name || "Unnamed station").trim(),
    country,
    countryCode: item.countrycode || "",
    region: item.countrycode === "PH" ? "Philippines" : country,
    genre: tags[0] ? tags[0].replace(/\b\w/g, (letter) => letter.toUpperCase()) : "Radio",
    band: "",
    frequency: null,
    callsign: "",
    town: item.state || "",
    province: "",
    language: item.language || "",
    codec: item.codec || "Audio",
    bitrate: item.bitrate ? `${item.bitrate} kbps` : "",
    stream: item.url_resolved || item.url || "",
    streamAlternates: item.url_resolved && item.url && item.url_resolved !== item.url ? [item.url] : [],
    homepage: item.homepage || "",
    description: [item.state, item.language].filter(Boolean).join(" · ") || "Live radio stream from Radio Browser.",
    clickcount: Number(item.clickcount) || 0,
  };
}

function applyDirectoryFix(station) {
  const normalizedName = normalizeStationName(station.name, true);
  const fix = state.extraCatalog.fixes.find((item) => normalizeStationName(item.name, true) === normalizedName);
  if (!fix) return station;
  const location = [fix.town, fix.province].filter(Boolean).join(", ");
  const frequencyUnit = fix.band === "AM" ? "kHz" : "MHz";
  return {
    ...station,
    region: "Philippines",
    country: "Philippines",
    countryCode: "PH",
    band: fix.band || station.band,
    frequency: fix.freq == null ? station.frequency : fix.freq,
    callsign: fix.callsign || station.callsign,
    town: fix.town || station.town,
    province: fix.province || station.province,
    description: [
      fix.band && fix.freq != null ? `${fix.band} ${fix.freq} ${frequencyUnit}` : "",
      fix.callsign,
      location,
    ].filter(Boolean).join(" · ") || station.description,
  };
}

function mergeDirectoryStations(directoryStations) {
  const stations = [...state.localStations];
  const playingStation = state.stations.find((station) => station.id === state.currentId);
  if (playingStation && !stations.some((station) => station.id === playingStation.id)) stations.push(playingStation);
  const identities = new Map();
  const names = new Map();
  const remember = (station, index) => {
    const identity = stationIdentity(station);
    const name = normalizeStationName(station.name);
    if (identity && !identities.has(identity)) identities.set(identity, index);
    if (name && !names.has(name)) names.set(name, index);
  };
  stations.forEach(remember);
  directoryStations.forEach((item) => {
    const station = applyDirectoryFix(stationFromDirectory(item));
    if (!station.stream) return;
    const identity = stationIdentity(station);
    const name = normalizeStationName(station.name);
    const identityMatch = identity ? identities.get(identity) : undefined;
    const nameMatch = identityMatch === undefined ? names.get(name) : undefined;
    const nameMatchedStation = nameMatch === undefined ? null : stations[nameMatch];
    const sameDial = nameMatchedStation
      && nameMatchedStation.band === station.band
      && nameMatchedStation.frequency === station.frequency
      && (!nameMatchedStation.callsign || nameMatchedStation.callsign.toLowerCase() === String(station.callsign || "").toLowerCase());
    const existingIndex = identityMatch === undefined ? sameDial ? nameMatch : undefined : identityMatch;
    if (existingIndex !== undefined) {
      const existing = stations[existingIndex];
      if (!existing.stream) {
        const updated = { ...existing, ...station, id: existing.id, name: existing.name };
        stations[existingIndex] = updated;
        if (existingIndex < state.localStations.length) state.localStations[existingIndex] = updated;
        remember(stations[existingIndex], existingIndex);
      }
      return;
    }
    const index = stations.push(station) - 1;
    remember(station, index);
  });

  const popular = new Map(state.extraCatalog.popular.map((name, index) => [normalizeStationName(name, true), index]));
  stations.sort((left, right) => {
    const leftRank = popular.has(normalizeStationName(left.name, true)) ? popular.get(normalizeStationName(left.name, true)) : Infinity;
    const rightRank = popular.has(normalizeStationName(right.name, true)) ? popular.get(normalizeStationName(right.name, true)) : Infinity;
    return leftRank - rightRank || (right.clickcount || 0) - (left.clickcount || 0);
  });
  return stations;
}

async function fetchDirectory(path) {
  const failures = [];
  for (const host of DIRECTORY_HOSTS) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 20000);
    try {
      const response = await fetch(`${host}${path}`, { signal: controller.signal });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return await response.json();
    } catch (error) {
      failures.push(`${host}: ${error.message}`);
    } finally {
      clearTimeout(timeout);
    }
  }
  throw new Error(`Radio Browser could not be reached. ${failures.join("; ")}`);
}

async function loadCountries() {
  try {
    const countries = await fetchDirectory("/json/countries?order=stationcount&reverse=true&hidebroken=true");
    const options = countries
      .filter((country) => country.iso_3166_1 && country.name)
      .map((country) => `<option value="${escapeHtml(country.iso_3166_1)}">${escapeHtml(country.name)}</option>`)
      .join("");
    countryFilter.insertAdjacentHTML("beforeend", options);
  } catch (error) {
    console.error(error);
    state.countryListUnavailable = true;
  }
}

function directoryPath() {
  const params = new URLSearchParams({
    hidebroken: "true",
    order: "clickcount",
    reverse: "true",
    limit: "1000",
  });
  if (state.countryCode) params.set("countrycode", state.countryCode);
  else if (state.region === "Philippines") params.set("countrycode", "PH");
  return `/json/stations/search?${params}`;
}

async function refreshDirectory() {
  const requestId = ++state.requestId;
  const path = directoryPath();
  showStatus("Loading live station directory…", "info");
  try {
    let directory = state.directoryCache.get(path);
    if (!directory) {
      directory = await fetchDirectory(path);
      if (!Array.isArray(directory)) throw new Error("Radio Browser returned an invalid station list.");
      state.directoryCache.set(path, directory);
    }
    if (requestId !== state.requestId) return;
    state.stations = mergeDirectoryStations(directory);
    const stationIds = new Set(state.stations.map((station) => station.id));
    state.history.forEach((entry) => {
      if (entry.station && !stationIds.has(entry.station.id)) {
        state.stations.push(entry.station);
        stationIds.add(entry.station.id);
      }
    });
    renderGenres();
    renderPresets();
    updateTuner();
    renderStations();
    showStatus(state.countryListUnavailable ? "Country list unavailable; use search or the region filters." : "");
  } catch (error) {
    console.error(error);
    if (requestId !== state.requestId) return;
    state.stations = mergeDirectoryStations([]);
    const stationIds = new Set(state.stations.map((station) => station.id));
    state.history.forEach((entry) => {
      if (entry.station && !stationIds.has(entry.station.id)) {
        state.stations.push(entry.station);
        stationIds.add(entry.station.id);
      }
    });
    renderGenres();
    renderPresets();
    updateTuner();
    renderStations();
    showStatus(`Live directory unavailable; showing bundled stations instead. ${error.message}`, "error");
  }
}

function extraStationToCatalogEntry(station) {
  if (!station || typeof station.id !== "string" || typeof station.name !== "string" || typeof station.url !== "string") {
    throw new Error("An entry in the bundled Philippine station catalog is invalid.");
  }
  const tags = Array.isArray(station.tags) ? station.tags : [];
  const genre = tags.slice(0, 2).map((tag) => tag === "opm" ? "OPM" : tag.charAt(0).toUpperCase() + tag.slice(1)).join(" & ") || "Philippine radio";
  const frequencyUnit = station.band === "AM" ? "kHz" : "MHz";
  const location = [station.town, station.province].filter(Boolean).join(", ");
  const stationDetails = [
    station.band && station.freq != null ? `${station.band} ${station.freq} ${frequencyUnit}` : "",
    station.callsign,
    location,
  ].filter(Boolean).join(" · ");

  return {
    id: station.id,
    name: station.name,
    country: "Philippines",
    countryCode: "PH",
    region: "Philippines",
    genre,
    band: station.band,
    frequency: station.freq,
    callsign: station.callsign || "",
    town: station.town || "",
    province: station.province || "",
    language: tags.join(" "),
    codec: "Internet stream",
    bitrate: "Live",
    stream: station.url,
    streamAlternates: Array.isArray(station.altUrls) ? station.altUrls.filter((url) => typeof url === "string" && /^https?:\/\//i.test(url)) : [],
    homepage: typeof station.homepage === "string" ? station.homepage : "",
    description: stationDetails || "Philippine radio station.",
  };
}

function metadataStationToCatalogEntry(station, index) {
  if (!station || typeof station.name !== "string" || !["AM", "FM"].includes(station.band) || typeof station.freq !== "number") {
    throw new Error("An entry in the bundled station metadata is invalid.");
  }
  const slug = station.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const frequencyUnit = station.band === "AM" ? "kHz" : "MHz";
  const location = [station.town, station.province].filter(Boolean).join(", ");
  const details = [
    `${station.band} ${station.freq} ${frequencyUnit}`,
    station.callsign,
    location,
  ].filter(Boolean).join(" · ");

  return {
    id: `metadata-${index}-${slug}`,
    name: station.name,
    country: "Philippines",
    countryCode: "PH",
    region: "Philippines",
    genre: "Station metadata",
    band: station.band,
    frequency: station.freq,
    callsign: station.callsign || "",
    town: station.town || "",
    province: station.province || "",
    language: "",
    codec: "Metadata only",
    bitrate: "",
    stream: "",
    homepage: "",
    description: `${details}. No stream URL is included in the bundled station metadata.`,
  };
}

function filteredStations() {
  const query = state.search.trim().toLowerCase();
  const selectedCountry = countryFilter.selectedOptions.length
    ? countryFilter.selectedOptions[0].textContent.trim().toLowerCase()
    : "";
  const historyIds = new Set(state.history.map((entry) => entry.id));
  return state.stations.filter((station) => {
    const matchesView = state.activeView === "tuner"
      ? state.tunerBand === "Online" ? !station.band : station.band === state.tunerBand
      : state.activeView === "favorites" ? state.favorites.has(station.id)
        : state.activeView === "history" ? historyIds.has(station.id)
          : true;
    const matchesRegion = state.activeView === "favorites" || state.activeView === "history" || state.region === "all"
      || (state.region === "favorites" ? state.favorites.has(station.id)
        : state.region === "World" ? station.region !== "Philippines"
          : station.region === state.region);
    const stationCountry = String(station.country || "").replace(/^the\s+/i, "").toLowerCase();
    const filterCountry = selectedCountry.replace(/^the\s+/i, "");
    const matchesCountry = !state.countryCode
      || station.countryCode === state.countryCode
      || stationCountry === filterCountry;
    const matchesGenre = state.genre === "all" || station.genre === state.genre;
    const matchesBand = state.band === "all" || (state.band === "Online" ? !station.band : station.band === state.band);
    const matchesQuery = !query || [
      station.name, station.country, station.genre, station.band, station.frequency, station.language,
      station.callsign, station.town, station.province, station.description,
    ].join(" ").toLowerCase().includes(query);
    return matchesView && matchesRegion && matchesCountry && matchesGenre && matchesBand && matchesQuery;
  }).sort((left, right) => {
    const leftHas = typeof left.stream === "string" && left.stream.length > 0 ? 0 : 1;
    const rightHas = typeof right.stream === "string" && right.stream.length > 0 ? 0 : 1;
    if (leftHas !== rightHas) return leftHas - rightHas;
    if (state.activeView !== "history") return 0;
    return state.history.findIndex((entry) => entry.id === left.id)
      - state.history.findIndex((entry) => entry.id === right.id);
  });
}

function renderStations() {
  const filtered = filteredStations();
  stationCount.textContent = `${filtered.length} ${filtered.length === 1 ? "station" : "stations"}`;
  const viewDetails = {
    tuner: ["FIND YOUR FREQUENCY", "On the dial"],
    browse: ["EXPLORE THE DIRECTORY", "All stations"],
    favorites: ["YOUR SAVED STATIONS", "Favorites"],
    history: ["YOUR LISTENING HISTORY", "Recently played"],
  };
  document.querySelector("#catalog-eyebrow").textContent = viewDetails[state.activeView][0];
  document.querySelector("#catalog-title").textContent = viewDetails[state.activeView][1];
  document.querySelector("#clear-history").hidden = state.activeView !== "history" || state.history.length === 0;
  document.querySelectorAll(".view-tab, .nav-button[data-view]").forEach((button) => {
    button.classList.toggle("active", button.dataset.view === state.activeView);
  });
  document.querySelector("#favorite-count").textContent = String(state.favorites.size);
  document.querySelectorAll("[data-region]").forEach((button) => {
    button.classList.toggle("active", button.dataset.region === state.region);
  });
  if (!filtered.length) {
    const message = state.activeView === "favorites" ? "Save a station with the heart button to add it here."
      : state.activeView === "history" ? "Stations you play will appear here."
        : "Try changing your search or filters.";
    stationGrid.innerHTML = `<div class="empty-state"><strong>No stations found</strong>${message}</div>`;
    return;
  }
  stationGrid.innerHTML = filtered.map((station) => {
    const isCurrent = station.id === state.currentId;
    const favorite = state.favorites.has(station.id);
    const hasStream = typeof station.stream === "string" && station.stream.length > 0;
    return `<article class="station-card ${isCurrent ? "selected" : ""}">
      <div class="station-card-top">
        <span class="station-region">${escapeHtml(station.region === "Philippines" ? "PHILIPPINES" : station.country.toUpperCase())}</span>
        <button class="favorite-button ${favorite ? "favorite" : ""}" type="button" data-action="favorite" data-id="${escapeHtml(station.id)}" aria-label="${favorite ? "Remove from" : "Add to"} favorites" aria-pressed="${favorite}">${favorite ? "♥" : "♡"}</button>
      </div>
      <div class="station-art" aria-hidden="true">${escapeHtml(station.name.trim().charAt(0).toUpperCase())}</div>
      <h3>${escapeHtml(station.name)}</h3>
      <p class="station-description">${escapeHtml(station.description)}</p>
      <div class="station-tags"><span>${escapeHtml(station.genre)}</span>${station.band ? `<span class="station-band ${station.band.toLowerCase()}">${escapeHtml(station.band)} ${escapeHtml(station.frequency)} ${station.band === "AM" ? "kHz" : "MHz"}</span>` : ""}<span>${escapeHtml(station.codec)}</span></div>
      <div class="station-card-bottom">
        <span class="station-country">${escapeHtml(station.country)}</span>
        ${hasStream
          ? `<button class="play-button ${isCurrent && !audioPlayer.paused ? "selected" : ""}" type="button" data-action="play" data-id="${escapeHtml(station.id)}">${isCurrent && !audioPlayer.paused ? "▶ On air" : "▶ Tune in"}</button>`
          : `<button class="play-button lookup-button" type="button" data-action="find-stream" data-id="${escapeHtml(station.id)}" ${state.streamLookups.has(station.id) ? "disabled" : ""} title="Search Radio Browser for a matching playable station">${state.streamLookups.has(station.id) ? "Searching…" : "Find stream"}</button>`}
      </div>
      ${station.homepage ? `<a class="station-homepage" href="${escapeHtml(station.homepage)}" target="_blank" rel="noopener noreferrer">Station website ↗</a>` : ""}
    </article>`;
  }).join("");
}

function updateTuner(station = currentStation()) {
  const isMatchingBand = station && (
    state.tunerBand === "Online" ? !station.band : station.band === state.tunerBand
  );
  const tunedStation = isMatchingBand ? station : null;
  const isOnline = state.tunerBand === "Online";
  frequencyReading.textContent = isOnline ? "WEB" : state.tunerBand === "FM" ? Number(state.frequency).toFixed(1) : String(Math.round(state.frequency));
  frequencyUnit.textContent = isOnline ? "" : state.tunerBand === "FM" ? "MHz" : "kHz";
  displayBand.textContent = `${state.tunerBand} BAND`;
  displayStation.textContent = tunedStation ? tunedStation.name.toUpperCase() : isOnline ? "SELECT AN ONLINE STATION" : "NO STATION AT THIS FREQUENCY";
  document.querySelector("#tuner-station-name").textContent = tunedStation ? tunedStation.name : "Choose a station";
  document.querySelector("#tuner-station-meta").textContent = tunedStation
    ? `${tunedStation.country} · ${tunedStation.genre} · ${tunedStation.description}`
    : isOnline ? "Choose an internet station from Browse or your Library." : "Try tuning to a listed station or use Auto Scan.";
  document.querySelector("#tuner-callsign").textContent = tunedStation
    ? [tunedStation.callsign, tunedStation.band && tunedStation.frequency != null
      ? `${tunedStation.band} ${tunedStation.frequency} ${tunedStation.band === "AM" ? "kHz" : "MHz"}` : ""]
      .filter(Boolean).join(" · ") || tunedStation.country.toUpperCase()
    : "OPENWAVE · WEB RADIO";
  document.querySelector("#tuner-state").textContent = tunedStation && !audioPlayer.paused ? "ON AIR" : tunedStation ? "TUNED" : "STANDBY";
  receiver.classList.toggle("is-playing", Boolean(tunedStation && !audioPlayer.paused));
  document.querySelectorAll("[data-band]").forEach((button) => {
    button.classList.toggle("active", button.dataset.band === state.tunerBand);
  });
  if (state.tunerBand === "FM") {
    frequencyDial.disabled = false;
    frequencyDial.min = "87.5";
    frequencyDial.max = "108";
    frequencyDial.step = "0.1";
    frequencyDial.value = String(Math.min(108, Math.max(87.5, state.frequency)));
    document.querySelector("#dial-range").textContent = "87.5 — 108.0 MHz";
    document.querySelector("#dial-min").textContent = "87.5";
    document.querySelector("#dial-max").textContent = "108.0";
  } else if (state.tunerBand === "AM") {
    frequencyDial.disabled = false;
    frequencyDial.min = "531";
    frequencyDial.max = "1710";
    frequencyDial.step = "9";
    frequencyDial.value = String(Math.min(1710, Math.max(531, state.frequency)));
    document.querySelector("#dial-range").textContent = "531 — 1710 kHz";
    document.querySelector("#dial-min").textContent = "531";
    document.querySelector("#dial-max").textContent = "1710";
  } else {
    frequencyDial.disabled = true;
    document.querySelector("#dial-range").textContent = "Internet streams";
    document.querySelector("#dial-min").textContent = "WEB";
    document.querySelector("#dial-max").textContent = "RADIO";
  }
}

function renderPresets() {
  const slots = state.presets[state.tunerBand] || [];
  presetGrid.innerHTML = slots.map((preset, index) => {
    const station = preset && state.stations.find((item) => item.id === preset.id);
    const label = station
      ? station.band && station.frequency != null
        ? `${station.frequency} ${station.band === "AM" ? "kHz" : "MHz"}`
        : station.name
      : preset ? "Unavailable" : "Empty";
    const title = station ? `Tune ${station.name}` : preset ? "Station not in the current directory" : "Save the current station here";
    return `<div class="preset-cell"><button class="preset-slot ${station ? "" : "empty"} ${station && station.id === state.currentId ? "current" : ""}" type="button" data-preset-slot="${index}" title="${escapeHtml(title)}"><strong>P${index + 1}</strong><span>${escapeHtml(label)}</span></button>${preset ? `<button class="preset-clear" type="button" data-clear-preset="${index}" aria-label="Clear preset P${index + 1}" title="Clear preset">×</button>` : ""}</div>`;
  }).join("");
  document.querySelector("#preset-hint").textContent = state.tunerBand === "Online"
    ? "Six web station presets"
    : `Six ${state.tunerBand} presets · choose an empty slot to save`;
}

function addToHistory(station) {
  state.history = [
    { id: station.id, playedAt: Date.now(), station: { ...station } },
    ...state.history.filter((entry) => entry.id !== station.id),
  ].slice(0, 100);
  try {
    saveHistory();
  } catch (error) {
    console.error(error);
    showStatus(error.message, "error");
  }
}

function stationMatchesMetadata(candidate, station) {
  const sameBandAndFrequency = candidate.band === station.band && candidate.frequency === station.frequency;
  const sameCallsign = !station.callsign || String(candidate.callsign || "").toLowerCase() === station.callsign.toLowerCase();
  const sameName = normalizeStationName(candidate.name, true) === normalizeStationName(station.name, true);
  const sameIdentity = Boolean(stationIdentity(station)) && stationIdentity(candidate) === stationIdentity(station);
  return candidate.countryCode === "PH" && Boolean(candidate.stream)
    && (sameIdentity || (sameName && sameBandAndFrequency && sameCallsign));
}

async function findStreamForStation(id, force = false) {
  const station = state.stations.find((item) => item.id === id);
  if (!station) return;
  if (!force && station.stream) return;
  if (state.streamLookups.has(id)) return;
  state.streamLookups.add(id);
  renderStations();
  showStatus(`Searching Radio Browser for ${station.name}…`, "info");

  try {
    const queries = [...new Set([station.name, station.callsign].filter(Boolean))];
    for (const query of queries) {
      const params = new URLSearchParams({
        countrycode: station.countryCode || "PH",
        hidebroken: "true",
        limit: "100",
        name: query,
      });
      const results = await fetchDirectory(`/json/stations/search?${params}`);
      if (!Array.isArray(results)) throw new Error("Radio Browser returned an invalid station list.");
      const match = results
        .map((item) => applyDirectoryFix(stationFromDirectory(item)))
        .find((candidate) => stationMatchesMetadata(candidate, station));
      if (!match) continue;

      const override = {
        stream: match.stream,
        streamAlternates: match.streamAlternates || [],
        homepage: match.homepage || station.homepage || "",
        genre: match.genre || "Radio",
        codec: match.codec || "Internet stream",
        bitrate: match.bitrate || "Live",
        description: match.description || `${station.band} ${station.frequency} ${station.band === "AM" ? "kHz" : "MHz"} · ${station.callsign || station.name}`,
      };
      const updatedStation = { ...station, ...match, ...override, id: station.id, name: station.name };
      state.streamOverrides[id] = override;
      const localIndex = state.localStations.findIndex((item) => item.id === id);
      if (localIndex >= 0) state.localStations[localIndex] = updatedStation;
      const stationIndex = state.stations.findIndex((item) => item.id === id);
      if (stationIndex >= 0) state.stations[stationIndex] = updatedStation;
      renderGenres();
      renderStations();
      try {
        saveStreamOverrides();
        showStatus(`Found a matching stream for ${station.name}. It is ready to play.`, "info");
      } catch (error) {
        console.error(error);
        showStatus(`Stream found for this session, but could not be saved: ${error.message}`, "error");
      }
      return;
    }
    throw new Error(`No exact match with a usable stream was found for ${station.name}.`);
  } finally {
    state.streamLookups.delete(id);
    renderStations();
  }
}

function setActiveView(view) {
  if (!["tuner", "browse", "favorites", "history"].includes(view)) return;
  state.activeView = view;
  state.countryCode = "";
  countryFilter.value = "";
  if (view === "tuner") {
    state.region = "Philippines";
  } else {
    state.region = "all";
    state.band = "all";
    bandFilter.value = "all";
  }
  renderStations();
  refreshDirectory();
}

function setTunerBand(band) {
  if (!["FM", "AM", "Online"].includes(band)) return;
  state.tunerBand = band;
  if (band === "FM" && (state.frequency < 87.5 || state.frequency > 108)) state.frequency = 98.3;
  if (band === "AM" && (state.frequency < 531 || state.frequency > 1710)) state.frequency = 999;
  if (band === "Online") state.frequency = 0;
  const station = currentStation();
  const stationMatchesBand = station && (band === "Online" ? !station.band : station.band === band);
  if (station && !stationMatchesBand) {
    state.currentId = null;
    destroyHLS();
    audioPlayer.pause();
    audioPlayer.removeAttribute("src");
    audioPlayer.load();
    updatePlayer(null, "STANDBY");
  }
  updateTuner();
  renderPresets();
  renderStations();
}

function tuneFrequency(value, play = true) {
  const minimum = state.tunerBand === "FM" ? 87.5 : 531;
  const maximum = state.tunerBand === "FM" ? 108 : 1710;
  const frequency = Math.min(maximum, Math.max(minimum, Number(value)));
  if (!Number.isFinite(frequency)) return;
  state.frequency = frequency;
  const stations = state.stations
    .filter((station) => station.band === state.tunerBand && Number.isFinite(station.frequency) && station.stream)
    .sort((left, right) => Math.abs(left.frequency - frequency) - Math.abs(right.frequency - frequency));
  const tolerance = state.tunerBand === "FM" ? 0.051 : 4.51;
  const station = stations[0] && Math.abs(stations[0].frequency - frequency) <= tolerance ? stations[0] : null;
  if (station && play) {
    playStation(station.id);
  } else if (!station) {
    state.currentId = null;
    audioPlayer.pause();
    audioPlayer.removeAttribute("src");
    updatePlayer(null, "NO STATION");
    updateTuner(null);
    renderStations();
    showStatus("No playable station at this frequency. Try another point on the dial.", "info");
  } else {
    updateTuner(station);
  }
}

function scanStations(direction = 1) {
  const stations = state.stations
    .filter((station) => state.tunerBand === "Online" ? !station.band && station.stream : station.band === state.tunerBand && Number.isFinite(station.frequency) && station.stream)
    .sort((left, right) => state.tunerBand === "Online" ? (right.clickcount || 0) - (left.clickcount || 0) : left.frequency - right.frequency);
  if (!stations.length) {
    showStatus(`No playable ${state.tunerBand} stations are available in the current lineup.`, "info");
    return;
  }
  const currentIndex = stations.findIndex((station) => station.id === state.currentId);
  const next = state.tunerBand === "Online"
    ? stations[(currentIndex < 0 ? (direction > 0 ? 0 : stations.length - 1) : currentIndex + direction + stations.length) % stations.length]
    : direction > 0
      ? stations.find((station) => station.frequency > state.frequency + 0.001) || stations[0]
      : [...stations].reverse().find((station) => station.frequency < state.frequency - 0.001) || stations[stations.length - 1];
  playStation(next.id);
}

function updateSleepCountdown() {
  if (!state.sleepEndsAt) return;
  const remaining = Math.max(0, Math.ceil((state.sleepEndsAt - Date.now()) / 1000));
  if (!remaining) {
    window.clearInterval(state.sleepInterval);
    state.sleepInterval = null;
    state.sleepEndsAt = null;
    sleepTimer.value = "0";
    timerAddButton.hidden = true;
    timerStatus.textContent = "Timer ended · playback stopped";
    audioPlayer.pause();
    return;
  }
  const minutes = Math.floor(remaining / 60);
  const seconds = String(remaining % 60).padStart(2, "0");
  timerStatus.textContent = `Playback stops in ${minutes}:${seconds}`;
}

function startSleepTimer(minutes) {
  window.clearInterval(state.sleepInterval);
  state.sleepInterval = null;
  state.sleepEndsAt = minutes ? Date.now() + minutes * 60 * 1000 : null;
  timerAddButton.hidden = !minutes;
  if (!minutes) {
    timerStatus.textContent = "Stops playback after your chosen time";
    return;
  }
  state.sleepInterval = window.setInterval(updateSleepCountdown, 1000);
  updateSleepCountdown();
}

function formatTime(seconds) {
  const totalSeconds = Math.max(0, Math.floor(seconds));
  const minutes = Math.floor(totalSeconds / 60);
  const remainder = String(totalSeconds % 60).padStart(2, "0");
  if (minutes >= 60) {
    return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, "0")}:${remainder}`;
  }
  return `${minutes}:${remainder}`;
}

function destroyHLS() {
  if (state.hls) {
    state.hls.destroy();
    state.hls = null;
  }
}

function isHLSUrl(url) {
  return typeof url === "string" && /\.m3u8/i.test(url);
}

function loadHLS(streamUrl) {
  destroyHLS();
  if (!window.Hls || !Hls.isSupported()) return false;
  const hls = new Hls({ enableWorker: true });
  hls.loadSource(streamUrl);
  hls.attachMedia(audioPlayer);
  state.hls = hls;
  return true;
}

function updateSeekControls(preview = false) {
  const station = currentStation();
  const ranges = audioPlayer.seekable;
  const start = ranges.length ? ranges.start(0) : 0;
  const end = ranges.length ? ranges.end(ranges.length - 1) : 0;
  const canSeek = Boolean(station && station.stream && Number.isFinite(start) && Number.isFinite(end) && end > start);
  playerSeek.disabled = !canSeek;

  if (!canSeek) {
    playerSeek.min = "0";
    playerSeek.max = "1";
    playerSeek.value = "0";
    seekCurrent.textContent = station && station.stream ? "LIVE" : "--:--";
    seekEnd.textContent = station && station.stream ? "LIVE" : "--:--";
    seekStatus.textContent = station
      ? station.stream ? "LIVE · SEEK UNAVAILABLE" : "NO STREAM"
      : "SELECT A STATION";
    return;
  }

  playerSeek.min = String(start);
  playerSeek.max = String(end);
  const requestedPosition = preview ? Number(playerSeek.value) : audioPlayer.currentTime;
  const position = Math.min(end, Math.max(start, Number.isFinite(requestedPosition) ? requestedPosition : start));
  playerSeek.value = String(position);
  seekCurrent.textContent = formatTime(position - start);
  seekEnd.textContent = formatTime(end - start);
  seekStatus.textContent = "SEEK";
}

function setMiniPlayerButtonOpen(isOpen) {
  const label = isOpen ? "Close floating mini player" : "Open floating mini player";
  miniPlayerToggle.setAttribute("aria-label", label);
  miniPlayerToggle.setAttribute("aria-pressed", String(isOpen));
  miniPlayerToggle.title = label;
}

function useInPageMiniPlayer(message, kind = "info") {
  playerDock.classList.add("is-floating");
  setMiniPlayerButtonOpen(true);
  showStatus(message, kind);
}

function syncPictureInPicture() {
  if (!pictureInPictureControls || !pictureInPictureWindow || pictureInPictureWindow.closed) return;

  const station = currentStation();
  const isPlaying = Boolean(station && !audioPlayer.paused);
  pictureInPictureControls.state.textContent = document.querySelector("#player-state").textContent;
  pictureInPictureControls.name.textContent = station ? station.name : "Choose a station";
  pictureInPictureControls.meta.textContent = station
    ? `${station.country} · ${station.genre} · ${station.codec} ${station.bitrate}`
    : "Select a station in MagicRadio to start listening.";
  pictureInPictureControls.art.textContent = station ? station.name.trim().charAt(0).toUpperCase() : "♫";
  pictureInPictureControls.play.disabled = !station || !station.stream;
  pictureInPictureControls.play.textContent = isPlaying ? "Ⅱ" : "▶";
  pictureInPictureControls.play.setAttribute("aria-label", station
    ? `${isPlaying ? "Pause" : "Play"} ${station.name}`
    : "Play selected station");
  pictureInPictureControls.volume.value = volumeControl.value;
}

function closePictureInPicture() {
  pictureInPictureWindow = null;
  pictureInPictureControls = null;
  setMiniPlayerButtonOpen(false);
}

async function openPictureInPicture() {
  let pipWindow;
  try {
    pipWindow = await window.documentPictureInPicture.requestWindow({ width: 360, height: 176 });
  } catch (error) {
    console.error(error);
    useInPageMiniPlayer(
      `Could not open the always-on-top player (${error.message}). Using the in-page mini player instead.`,
      "error",
    );
    return;
  }

  pictureInPictureWindow = pipWindow;
  const pipDocument = pipWindow.document;
  const style = pipDocument.createElement("style");
  style.textContent = `
    * { box-sizing: border-box; }
    :root { color-scheme: dark; font-family: Inter, "Segoe UI", Arial, sans-serif; }
    body { background: #08110f; color: #edf5f2; font-size: 13px; margin: 0; }
    button, input { font: inherit; }
    .pip-player { background: linear-gradient(145deg, #14221f, #0d1714); border: 1px solid #293d35; border-radius: 15px; display: flex; flex-direction: column; height: 100vh; justify-content: space-between; padding: 14px; }
    .pip-now-playing, .pip-controls { align-items: center; display: flex; gap: 11px; }
    .pip-art { align-items: center; background: #123b2b; border: 1px solid #4fe095; border-radius: 50%; color: #4fe095; display: flex; flex: 0 0 42px; font-size: 17px; height: 42px; justify-content: center; }
    .pip-copy { flex: 1; min-width: 0; }
    .pip-state, .pip-name, .pip-meta { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .pip-state { color: #4fe095; font-size: 9px; font-weight: 800; letter-spacing: .8px; }
    .pip-name { font-size: 13px; font-weight: 700; margin-top: 2px; }
    .pip-meta { color: #93a49f; font-size: 10px; margin-top: 2px; }
    .pip-close, .pip-play { align-items: center; border: 0; cursor: pointer; display: flex; justify-content: center; }
    .pip-close { background: transparent; border-radius: 7px; color: #a4b8af; font-size: 19px; height: 30px; width: 30px; }
    .pip-close:hover { background: #22342d; color: #fff; }
    .pip-play { background: #4fe095; border-radius: 50%; color: #172010; flex: 0 0 38px; font-size: 16px; height: 38px; }
    .pip-play:disabled { background: #303a31; color: #82948d; cursor: not-allowed; }
    .pip-volume { align-items: center; color: #a4b8af; display: flex; flex: 1; gap: 9px; }
    .pip-volume input { accent-color: #4fe095; min-width: 0; width: 100%; }
    button:focus-visible, input:focus-visible { outline: 2px solid #d5ffe7; outline-offset: 2px; }
  `;
  pipDocument.head.replaceChildren(style);
  pipDocument.title = "MagicRadio — Mini Player";
  pipDocument.body.innerHTML = `
    <main class="pip-player">
      <div class="pip-now-playing">
        <div class="pip-art" id="pip-art" aria-hidden="true">♫</div>
        <div class="pip-copy">
          <span class="pip-state" id="pip-state">STANDBY</span>
          <strong class="pip-name" id="pip-name">Choose a station</strong>
          <span class="pip-meta" id="pip-meta">Select a station in MagicRadio to start listening.</span>
        </div>
        <button class="pip-close" id="pip-close" type="button" aria-label="Close floating mini player" title="Close">×</button>
      </div>
      <div class="pip-controls">
        <button class="pip-play" id="pip-play" type="button" aria-label="Play selected station" disabled>▶</button>
        <label class="pip-volume"><span aria-hidden="true">◖</span><input id="pip-volume" type="range" min="0" max="1" step="0.01" value="0.8" aria-label="Volume"></label>
      </div>
    </main>
  `;

  pictureInPictureControls = {
    art: pipDocument.querySelector("#pip-art"),
    close: pipDocument.querySelector("#pip-close"),
    meta: pipDocument.querySelector("#pip-meta"),
    name: pipDocument.querySelector("#pip-name"),
    play: pipDocument.querySelector("#pip-play"),
    state: pipDocument.querySelector("#pip-state"),
    volume: pipDocument.querySelector("#pip-volume"),
  };
  pictureInPictureControls.play.addEventListener("click", togglePlayback);
  pictureInPictureControls.close.addEventListener("click", () => pipWindow.close());
  pictureInPictureControls.volume.addEventListener("input", () => {
    volumeControl.value = pictureInPictureControls.volume.value;
    volumeControl.dispatchEvent(new Event("input", { bubbles: true }));
  });
  pipWindow.addEventListener("pagehide", closePictureInPicture, { once: true });
  setMiniPlayerButtonOpen(true);
  syncPictureInPicture();
}

async function toggleMiniPlayer() {
  if (pictureInPictureWindow && !pictureInPictureWindow.closed) {
    pictureInPictureWindow.close();
    return;
  }

  if (playerDock.classList.contains("is-floating")) {
    playerDock.classList.remove("is-floating");
    setMiniPlayerButtonOpen(false);
    return;
  }

  if (!window.documentPictureInPicture) {
    useInPageMiniPlayer(
      "This browser does not support an always-on-top player. The in-page mini player will not stay visible when the browser is minimized.",
    );
    return;
  }

  await openPictureInPicture();
}

function updatePlayer(station, message) {
  document.querySelector("#player-name").textContent = station ? station.name : "Choose a station";
  document.querySelector("#player-meta").textContent = station
    ? `${station.country} · ${station.genre} · ${station.codec} ${station.bitrate}`
    : "Live audio streams play from the station provider.";
  document.querySelector("#player-state").textContent = message;
  document.querySelector("#player-art").textContent = station ? station.name.trim().charAt(0).toUpperCase() : "♫";
  document.querySelector("#connection-label").textContent = station && !audioPlayer.paused ? "ON AIR" : station ? "TUNED" : "READY TO TUNE";
  const isPlaying = Boolean(station && !audioPlayer.paused);
  playerPlayButton.disabled = !station || !station.stream;
  playerPlayButton.textContent = isPlaying ? "Ⅱ" : "▶";
  playerPlayButton.setAttribute("aria-label", station ? `${isPlaying ? "Pause" : "Play"} ${station.name}` : "Play selected station");
  updateTuner(station);
  renderPresets();
  renderStations();
  updateSeekControls();
  syncPictureInPicture();
}

async function playStation(id, streamIndex = 0) {
  const station = state.stations.find((item) => item.id === id);
  if (!station) throw new Error("That station is not in the built-in lineup.");

  // If no stream URL, try to auto-find one from Radio Browser first
  if (!station.stream || station.stream.trim().length === 0) {
    showStatus(station.name + " has no stream. Searching for a match…", "info");
    try {
await findStreamForStation(id, true);
      const updated = state.stations.find((item) => item.id === id);
      if (!updated || !updated.stream) {
        throw new Error("No playable stream found for " + station.name + ".");
      }
    } catch (lookupError) {
      throw new Error(station.name + " has no stream URL and no match was found. Try the station website.");
    }
  }

  const streams = [station.stream, ...(Array.isArray(station.streamAlternates) ? station.streamAlternates : [])]
    .filter((stream, index, list) => typeof stream === "string" && /^https?:\/\//i.test(stream) && list.indexOf(stream) === index);
  if (!streams.length || !streams[streamIndex]) {
    throw new Error(station.name + " has no usable stream URL.");
  }

  destroyHLS();
  state.currentId = station.id;
  state.currentStreamIndex = streamIndex;
  state.tunerBand = ["FM", "AM"].includes(station.band) ? station.band : "Online";
  if (state.activeView === "tuner") state.region = station.region === "Philippines" ? "Philippines" : "World";
  if (Number.isFinite(station.frequency)) state.frequency = station.frequency;
  else state.frequency = 0;
  addToHistory(station);
  audioPlayer.pause();
  audioPlayer.removeAttribute("src");
  audioPlayer.load();

  const firstStream = streams[streamIndex];
  if (isHLSUrl(firstStream)) {
    if (!loadHLS(firstStream)) {
      updatePlayer(station, "STREAM UNAVAILABLE");
      showStatus("HLS playback is not supported in this browser for " + station.name + ".", "error");
      return;
    }
    renderPresets();
    updatePlayer(station, "CONNECTING TO STATION");
    showStatus("");
  } else {
    audioPlayer.src = firstStream;
    audioPlayer.load();
    renderPresets();
    updatePlayer(station, "CONNECTING TO STATION");
    showStatus("");
    try {
      await audioPlayer.play();
    } catch (error) {
      if (error.name === "NotAllowedError") {
        updatePlayer(station, "READY TO PLAY");
        showStatus("The station is selected. Press play in the player to start listening.", "info");
        return;
      }
      updatePlayer(station, "STREAM UNAVAILABLE");
      showStatus("Stream failed. Searching for a replacement…", "info");
      retryWithStreamLookup(id, firstStream);
    }
  }
}

// When a stream fails to play, automatically search Radio Browser for a replacement
async function retryWithStreamLookup(id, failedStream) {
  showStatus("Stream failed. Searching for a replacement…", "info");
  try {
    await findStreamForStation(id);
    const replacement = state.stations.find((item) => item.id === id);
    if (replacement && replacement.stream && replacement.stream !== failedStream) {
      showStatus("Found a replacement stream. Retrying…", "info");
      return playStation(id, 0);
    }
  } catch (lookupError) {
    // fall through
  }
  const station = state.stations.find((item) => item.id === id);
  updatePlayer(station, "STREAM UNAVAILABLE");
  showStatus("Could not play this station. Try the station website or another stream.", "error");
}


async function initialize() {
  try {
    const [response, extraResponse, favorites] = await Promise.all([
      fetch("./stations.json"),
      fetch("./extra-stations.json"),
      Promise.resolve(readFavorites()),
    ]);
    if (!response.ok) throw new Error(`Station catalog failed to load (${response.status}).`);
    if (!extraResponse.ok) throw new Error(`Bundled Philippine stations failed to load (${extraResponse.status}).`);
    const stations = await response.json();
    const extraCatalog = await extraResponse.json();
    if (!Array.isArray(stations) || !stations.length) throw new Error("Station catalog is empty or invalid.");
    if (!extraCatalog || !Array.isArray(extraCatalog.stations)) throw new Error("Bundled Philippine station catalog is empty or invalid.");
    if (!Array.isArray(extraCatalog.fixes) || !Array.isArray(extraCatalog.popular)) throw new Error("Bundled station metadata is empty or invalid.");
    const availableStations = [
      ...stations.map((station) => ({
        ...station,
        countryCode: station.country === "Philippines" ? "PH" : station.countryCode || "",
      })),
      ...extraCatalog.stations.map(extraStationToCatalogEntry),
    ];
    const availableIdentities = new Set(availableStations.map(stationIdentity).filter(Boolean));
    const metadataStations = extraCatalog.fixes
      .map(metadataStationToCatalogEntry)
      .filter((station) => !availableIdentities.has(stationIdentity(station)));
    state.localStations = [...availableStations, ...metadataStations];
    state.extraCatalog = extraCatalog;
    state.streamOverrides = readStreamOverrides();
    state.localStations = state.localStations.map((station) => state.streamOverrides[station.id]
      ? { ...station, ...state.streamOverrides[station.id] }
      : station);
    state.favorites = favorites;
    state.history = readHistory();
    state.presets = readPresets();
    const storedVolume = localStorage.getItem("openwave-volume-v1");
    const savedVolume = Number(storedVolume);
    if (storedVolume !== null && Number.isFinite(savedVolume) && savedVolume >= 0 && savedVolume <= 1) {
      volumeControl.value = String(savedVolume);
      audioPlayer.volume = savedVolume;
    } else {
      audioPlayer.volume = Number(volumeControl.value);
    }
    state.stations = mergeDirectoryStations([]);
    const stationIds = new Set(state.stations.map((station) => station.id));
    state.history.forEach((entry) => {
      if (entry.station && !stationIds.has(entry.station.id)) {
        state.stations.push(entry.station);
        stationIds.add(entry.station.id);
      }
    });
    renderGenres();
    renderPresets();
    updateTuner();
    renderStations();
    await Promise.all([loadCountries(), refreshDirectory()]);
    renderPresets();
    renderStations();
    state.stations.filter((s) => !s.stream).forEach((s) => findStreamForStation(s.id));
    if (state.countryListUnavailable && !statusMessage.classList.contains("error")) {
      showStatus("The country list is unavailable; region filters and search are still available.", "info");
    }
  } catch (error) {
    console.error(error);
    showStatus(error.message || "The station catalog could not be loaded.", "error");
  }
}

document.querySelectorAll("[data-view]").forEach((button) => {
  button.addEventListener("click", () => setActiveView(button.dataset.view));
});

document.querySelector("#clear-history").addEventListener("click", () => {
  state.history = [];
  try {
    saveHistory();
    renderStations();
    showStatus("Listening history cleared.", "info");
  } catch (error) {
    console.error(error);
    showStatus(error.message || "Listening history could not be cleared.", "error");
  }
});

document.querySelector("#region-filters").addEventListener("click", (event) => {
  const button = event.target.closest("[data-region]");
  if (!button) return;
  state.region = button.dataset.region;
  state.countryCode = "";
  countryFilter.value = "";
  renderStations();
  refreshDirectory();
});

document.querySelector(".band-switch").addEventListener("click", (event) => {
  const button = event.target.closest("[data-band]");
  if (button) setTunerBand(button.dataset.band);
});

frequencyDial.addEventListener("input", () => {
  state.frequency = Number(frequencyDial.value);
  updateTuner(null);
});
frequencyDial.addEventListener("change", () => tuneFrequency(frequencyDial.value));
document.querySelector("#tune-down").addEventListener("click", () => {
  if (state.tunerBand !== "Online") tuneFrequency(Number(state.frequency) - (state.tunerBand === "FM" ? 0.1 : 9));
});
document.querySelector("#tune-up").addEventListener("click", () => {
  if (state.tunerBand !== "Online") tuneFrequency(Number(state.frequency) + (state.tunerBand === "FM" ? 0.1 : 9));
});
document.querySelector("#scan-button").addEventListener("click", () => scanStations(1));

presetGrid.addEventListener("click", async (event) => {
  const clearButton = event.target.closest("[data-clear-preset]");
  if (clearButton) {
    const index = Number(clearButton.dataset.clearPreset);
    state.presets[state.tunerBand][index] = null;
    try {
      savePresets();
      renderPresets();
      showStatus(`Preset P${index + 1} cleared.`, "info");
    } catch (error) {
      console.error(error);
      showStatus(error.message || "The preset could not be cleared.", "error");
    }
    return;
  }
  const button = event.target.closest("[data-preset-slot]");
  if (!button) return;
  const index = Number(button.dataset.presetSlot);
  const slots = state.presets[state.tunerBand];
  const preset = slots[index];
  try {
    if (preset) {
      const station = state.stations.find((item) => item.id === preset.id);
      if (!station) {
        showStatus("This saved station is not in the current station directory.", "info");
        return;
      }
      await playStation(station.id);
      return;
    }
    const station = currentStation();
    if (!station || !station.stream || (state.tunerBand !== "Online" && station.band !== state.tunerBand)) {
      showStatus("Tune to a playable station in this band before saving a preset.", "info");
      return;
    }
    slots[index] = { id: station.id };
    savePresets();
    renderPresets();
    showStatus(`${station.name} saved to P${index + 1}.`, "info");
  } catch (error) {
    console.error(error);
    showStatus(error.message || "The preset could not be saved.", "error");
  }
});

sleepTimer.addEventListener("change", () => startSleepTimer(Number(sleepTimer.value)));
timerAddButton.addEventListener("click", () => {
  if (!state.sleepEndsAt) return;
  state.sleepEndsAt += 15 * 60 * 1000;
  updateSleepCountdown();
});

volumeControl.addEventListener("input", () => {
  audioPlayer.volume = Number(volumeControl.value);
  try {
    localStorage.setItem("openwave-volume-v1", volumeControl.value);
  } catch (error) {
    console.error(error);
    showStatus(`Volume preference could not be saved: ${error.message}`, "error");
  }
  syncPictureInPicture();
});

searchInput.addEventListener("input", () => {
  state.search = searchInput.value;
  renderStations();
});

genreFilter.addEventListener("change", () => {
  state.genre = genreFilter.value;
  renderStations();
});

bandFilter.addEventListener("change", () => {
  if (state.activeView === "tuner" && bandFilter.value !== "all") {
    const selectedBand = bandFilter.value;
    bandFilter.value = "all";
    state.band = "all";
    setTunerBand(selectedBand);
    return;
  }
  state.band = bandFilter.value;
  renderStations();
});

countryFilter.addEventListener("change", () => {
  state.countryCode = countryFilter.value;
  state.region = "all";
  renderStations();
  refreshDirectory();
});

async function togglePlayback() {
  const station = currentStation();
  if (!station) return;
  try {
    if (audioPlayer.paused) await audioPlayer.play();
    else audioPlayer.pause();
  } catch (error) {
    updatePlayer(station, "STREAM UNAVAILABLE");
    showStatus(`Could not play ${station.name}. Try the station website or another stream.`, "error");
  }
}

playerPlayButton.addEventListener("click", togglePlayback);
miniPlayerToggle.addEventListener("click", toggleMiniPlayer);

playerSeek.addEventListener("input", () => updateSeekControls(true));
playerSeek.addEventListener("change", () => {
  if (!playerSeek.disabled) audioPlayer.currentTime = Number(playerSeek.value);
});

stationGrid.addEventListener("click", async (event) => {
  const button = event.target.closest("[data-action]");
  if (!button) return;
  try {
    if (button.dataset.action === "favorite") {
      const { id } = button.dataset;
      if (state.favorites.has(id)) state.favorites.delete(id);
      else state.favorites.add(id);
      saveFavorites();
      renderStations();
    } else if (button.dataset.action === "play") {
      await playStation(button.dataset.id);
    } else if (button.dataset.action === "find-stream") {
      await findStreamForStation(button.dataset.id);
    }
  } catch (error) {
    console.error(error);
    showStatus(error.message || "The requested action could not be completed.", "error");
  }
});

audioPlayer.addEventListener("playing", () => {
  const station = currentStation();
  if (!station) return;
  updatePlayer(station, "ON AIR");
  showStatus("");
});

audioPlayer.addEventListener("waiting", () => {
  const station = currentStation();
  if (station) updatePlayer(station, "BUFFERING");
});

audioPlayer.addEventListener("pause", () => {
  if (!audioPlayer.ended && currentStation()) updatePlayer(currentStation(), "PAUSED");
});

["canplay", "durationchange", "loadedmetadata", "progress", "seeked", "timeupdate"].forEach((eventName) => {
  audioPlayer.addEventListener(eventName, () => updateSeekControls());
});

audioPlayer.addEventListener("error", () => {
  const station = currentStation();
  if (!station) return;
  destroyHLS();
  const streams = [station.stream, ...(Array.isArray(station.streamAlternates) ? station.streamAlternates : [])]
    .filter((stream, index, list) => typeof stream === "string" && /^https?:\/\//i.test(stream) && list.indexOf(stream) === index);
  if (state.currentStreamIndex + 1 < streams.length) {
    state.currentStreamIndex += 1;
    showStatus("Primary stream unavailable. Trying backup stream for " + station.name + ".", "info");
    const nextStream = streams[state.currentStreamIndex];
    if (isHLSUrl(nextStream)) {
      if (!loadHLS(nextStream)) {
        updatePlayer(station, "STREAM UNAVAILABLE");
        showStatus("Backup stream could not be loaded.", "error");
      }
      return;
    }
    audioPlayer.src = nextStream;
    audioPlayer.load();
    audioPlayer.play().catch((error) => {
      if (error.name !== "NotAllowedError") console.error(error);
    });
    return;
  }
  updatePlayer(station, "STREAM UNAVAILABLE");
  showStatus("Stream error. Searching for a replacement…", "info");
  retryWithStreamLookup(station.id, station.stream);
});

setTunerBand("FM");
renderPresets();
renderStations();
initialize();
