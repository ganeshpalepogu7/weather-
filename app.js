/**
 * Weather Dashboard — app.js
 * Fetches live weather data from Open-Meteo (no API key required).
 *
 * APIs used:
 *   • Geocoding:   https://geocoding-api.open-meteo.com/v1/search
 *   • Weather:     https://api.open-meteo.com/v1/forecast
 */

// ── DOM References ───────────────────────────────────────────
const searchForm       = document.getElementById("search-form");
const searchInput      = document.getElementById("search-input");
const searchBtn        = document.getElementById("search-btn");
const suggestionsList  = document.getElementById("suggestions-list");
const loader           = document.getElementById("loader");
const errorBanner      = document.getElementById("error-banner");
const errorMsg         = document.getElementById("error-msg");
const errorClose       = document.getElementById("error-close");
const welcomeSection   = document.getElementById("welcome-section");
const dashboard        = document.getElementById("dashboard");

// Dashboard elements
const cityName     = document.getElementById("city-name");
const cityCoords   = document.getElementById("city-coords");
const cityDatetime = document.getElementById("city-datetime");
const currentIcon  = document.getElementById("current-icon");
const currentTemp  = document.getElementById("current-temp");
const currentDesc  = document.getElementById("current-desc");
const feelsLike    = document.getElementById("feels-like");
const humidity     = document.getElementById("humidity");
const windSpeed    = document.getElementById("wind-speed");
const pressure     = document.getElementById("pressure");
const uvIndex      = document.getElementById("uv-index");
const visibility   = document.getElementById("visibility");
const hourlyTrack  = document.getElementById("hourly-track");
const weeklyGrid   = document.getElementById("weekly-grid");

// ── State ────────────────────────────────────────────────────
let debounceTimer   = null;
let suggestionCache = [];

// ── WMO Weather Code Mapping ─────────────────────────────────
const WMO_CODES = {
  0:  { desc: "Clear sky",            icon: "☀️" },
  1:  { desc: "Mainly clear",         icon: "🌤️" },
  2:  { desc: "Partly cloudy",        icon: "⛅" },
  3:  { desc: "Overcast",             icon: "☁️" },
  45: { desc: "Fog",                  icon: "🌫️" },
  48: { desc: "Depositing rime fog",  icon: "🌫️" },
  51: { desc: "Light drizzle",        icon: "🌦️" },
  53: { desc: "Moderate drizzle",     icon: "🌦️" },
  55: { desc: "Dense drizzle",        icon: "🌧️" },
  56: { desc: "Light freezing drizzle", icon: "🌧️" },
  57: { desc: "Dense freezing drizzle",  icon: "🌧️" },
  61: { desc: "Slight rain",          icon: "🌧️" },
  63: { desc: "Moderate rain",        icon: "🌧️" },
  65: { desc: "Heavy rain",           icon: "🌧️" },
  66: { desc: "Light freezing rain",  icon: "🌧️" },
  67: { desc: "Heavy freezing rain",  icon: "🌧️" },
  71: { desc: "Slight snowfall",      icon: "🌨️" },
  73: { desc: "Moderate snowfall",    icon: "🌨️" },
  75: { desc: "Heavy snowfall",       icon: "❄️" },
  77: { desc: "Snow grains",          icon: "🌨️" },
  80: { desc: "Slight rain showers",  icon: "🌦️" },
  81: { desc: "Moderate rain showers",icon: "🌧️" },
  82: { desc: "Violent rain showers", icon: "⛈️" },
  85: { desc: "Slight snow showers",  icon: "🌨️" },
  86: { desc: "Heavy snow showers",   icon: "❄️" },
  95: { desc: "Thunderstorm",         icon: "⛈️" },
  96: { desc: "Thunderstorm with slight hail", icon: "⛈️" },
  99: { desc: "Thunderstorm with heavy hail",  icon: "⛈️" },
};

/**
 * Get description & icon for a WMO weather code.
 */
function getWeatherMeta(code) {
  return WMO_CODES[code] || { desc: "Unknown", icon: "🌡️" };
}

// ── Utility Helpers ──────────────────────────────────────────

/** Show the loading spinner */
function showLoader() {
  loader.classList.add("active");
  welcomeSection.classList.add("hidden");
  dashboard.hidden = true;
}

/** Hide the loading spinner */
function hideLoader() {
  loader.classList.remove("active");
}

/** Show an error message */
function showError(message) {
  errorMsg.textContent = message;
  errorBanner.classList.add("active");
}

/** Hide the error message */
function hideError() {
  errorBanner.classList.remove("active");
}

/** Format an ISO date string into a friendly time string */
function formatTime(isoString) {
  const date = new Date(isoString);
  return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

/** Format an ISO date string into a day name */
function formatDayName(isoString, short = false) {
  const date = new Date(isoString);
  return date.toLocaleDateString([], {
    weekday: short ? "short" : "long",
  });
}

/** Format current date & time */
function formatDateTime(timezone) {
  const now = new Date();
  return now.toLocaleString([], {
    weekday: "long",
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: timezone,
  });
}

// ── API Functions (async/await + Fetch) ──────────────────────

/**
 * Search cities by name using Open-Meteo Geocoding API.
 * Returns an array of location objects.
 */
async function searchCities(query) {
  if (!query || query.trim().length < 2) return [];

  const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(query.trim())}&count=6&language=en&format=json`;

  const response = await fetch(url);

  if (!response.ok) {
    throw new Error(`Geocoding request failed (HTTP ${response.status})`);
  }

  const data = await response.json();
  return data.results || [];
}

/**
 * Fetch weather data for given coordinates from Open-Meteo.
 * Requests current conditions, 24-hour hourly, and 7-day daily forecasts.
 */
async function fetchWeather(latitude, longitude, timezone = "auto") {
  const params = new URLSearchParams({
    latitude,
    longitude,
    timezone,
    current: [
      "temperature_2m",
      "relative_humidity_2m",
      "apparent_temperature",
      "weather_code",
      "wind_speed_10m",
      "surface_pressure",
      "uv_index",
      "visibility",
    ].join(","),
    hourly: ["temperature_2m", "weather_code"].join(","),
    daily: [
      "weather_code",
      "temperature_2m_max",
      "temperature_2m_min",
    ].join(","),
    forecast_days: 7,
  });

  const url = `https://api.open-meteo.com/v1/forecast?${params.toString()}`;

  const response = await fetch(url);

  if (!response.ok) {
    throw new Error(`Weather request failed (HTTP ${response.status})`);
  }

  const data = await response.json();

  // Validate that we received the expected nested structure
  if (!data.current || !data.hourly || !data.daily) {
    throw new Error("Unexpected API response structure — missing forecast data.");
  }

  return data;
}

// ── Render Functions ─────────────────────────────────────────

/**
 * Render the entire dashboard with weather data.
 * Parses complex nested JSON objects from the API response.
 */
function renderDashboard(location, weather) {
  // ── Location header
  cityName.textContent = `${location.name}${location.admin1 ? `, ${location.admin1}` : ""}`;
  cityCoords.textContent = `${location.latitude.toFixed(2)}°N, ${location.longitude.toFixed(2)}°E  ·  ${location.country || ""}`;
  cityDatetime.textContent = formatDateTime(weather.timezone);

  // ── Current conditions (parsing nested current object)
  const cur = weather.current;
  const meta = getWeatherMeta(cur.weather_code);

  currentIcon.textContent  = meta.icon;
  currentTemp.textContent  = Math.round(cur.temperature_2m);
  currentDesc.textContent  = meta.desc;
  feelsLike.textContent    = `${Math.round(cur.apparent_temperature)}°C`;
  humidity.textContent     = `${cur.relative_humidity_2m}%`;
  windSpeed.textContent    = `${cur.wind_speed_10m} km/h`;
  pressure.textContent     = `${Math.round(cur.surface_pressure)} hPa`;
  uvIndex.textContent      = cur.uv_index !== undefined ? cur.uv_index.toFixed(1) : "—";
  visibility.textContent   = cur.visibility !== undefined
    ? `${(cur.visibility / 1000).toFixed(1)} km`
    : "—";

  // ── Hourly forecast (next 24 hours)
  renderHourly(weather.hourly);

  // ── Daily forecast (7 days)
  renderWeekly(weather.daily);

  // Show dashboard
  welcomeSection.classList.add("hidden");
  dashboard.hidden = false;
}

/**
 * Render scrollable hourly forecast cards.
 * Iterates over nested hourly arrays (time[], temperature_2m[], weather_code[]).
 */
function renderHourly(hourly) {
  hourlyTrack.innerHTML = "";

  // Find the index of the current hour
  const now = new Date();
  let startIdx = 0;
  for (let i = 0; i < hourly.time.length; i++) {
    if (new Date(hourly.time[i]) >= now) {
      startIdx = i;
      break;
    }
  }

  const count = Math.min(24, hourly.time.length - startIdx);

  for (let i = 0; i < count; i++) {
    const idx = startIdx + i;
    const time = hourly.time[idx];
    const temp = hourly.temperature_2m[idx];
    const code = hourly.weather_code[idx];
    const meta = getWeatherMeta(code);

    const card = document.createElement("div");
    card.className = `hour-card${i === 0 ? " now" : ""}`;
    card.innerHTML = `
      <span class="hour-card__time">${i === 0 ? "Now" : formatTime(time)}</span>
      <span class="hour-card__icon">${meta.icon}</span>
      <span class="hour-card__temp">${Math.round(temp)}°</span>
    `;
    hourlyTrack.appendChild(card);
  }
}

/**
 * Render the 7-day forecast grid.
 * Iterates over nested daily arrays (time[], temperature_2m_max[], temperature_2m_min[], weather_code[]).
 */
function renderWeekly(daily) {
  weeklyGrid.innerHTML = "";

  for (let i = 0; i < daily.time.length; i++) {
    const date = daily.time[i];
    const high = daily.temperature_2m_max[i];
    const low  = daily.temperature_2m_min[i];
    const code = daily.weather_code[i];
    const meta = getWeatherMeta(code);

    const isToday = i === 0;
    const dayLabel = isToday ? "Today" : formatDayName(date + "T00:00:00");

    const card = document.createElement("div");
    card.className = "day-card";
    card.innerHTML = `
      <span class="day-card__name">${dayLabel}</span>
      <span class="day-card__icon">${meta.icon}</span>
      <span class="day-card__temps">
        <span class="day-card__high">${Math.round(high)}°</span>
        <span class="day-card__low">${Math.round(low)}°</span>
      </span>
    `;
    weeklyGrid.appendChild(card);
  }
}

// ── Search & Suggestions ─────────────────────────────────────

/** Render city suggestions in the dropdown */
function renderSuggestions(results) {
  suggestionCache = results;
  suggestionsList.innerHTML = "";

  if (results.length === 0) {
    hideSuggestions();
    return;
  }

  results.forEach((loc, idx) => {
    const li = document.createElement("li");
    li.setAttribute("role", "option");
    li.dataset.index = idx;

    const regionParts = [loc.admin1, loc.country].filter(Boolean);
    li.innerHTML = `${loc.name} <span class="suggestion__country">${regionParts.join(", ")}</span>`;
    suggestionsList.appendChild(li);
  });

  suggestionsList.classList.add("active");
}

function hideSuggestions() {
  suggestionsList.classList.remove("active");
  suggestionsList.innerHTML = "";
}

/** Handle picking a suggestion */
async function selectCity(location) {
  hideSuggestions();
  searchInput.value = location.name;
  hideError();
  showLoader();

  try {
    const weather = await fetchWeather(
      location.latitude,
      location.longitude,
      location.timezone || "auto"
    );
    hideLoader();
    renderDashboard(location, weather);
  } catch (err) {
    hideLoader();
    showError(err.message || "Failed to fetch weather data. Please try again.");
    console.error("Weather fetch error:", err);
  }
}

// ── Event Listeners ──────────────────────────────────────────

// Debounced city search on input
searchInput.addEventListener("input", () => {
  const query = searchInput.value.trim();
  clearTimeout(debounceTimer);

  if (query.length < 2) {
    hideSuggestions();
    return;
  }

  debounceTimer = setTimeout(async () => {
    try {
      const results = await searchCities(query);
      renderSuggestions(results);
    } catch (err) {
      console.error("Geocoding error:", err);
      // Silent fail on suggestions — user can still submit the form
    }
  }, 320);
});

// Click on a suggestion
suggestionsList.addEventListener("click", (e) => {
  const li = e.target.closest("li");
  if (!li) return;
  const idx = Number(li.dataset.index);
  if (suggestionCache[idx]) {
    selectCity(suggestionCache[idx]);
  }
});

// Form submit — use first suggestion or search
searchForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const query = searchInput.value.trim();
  if (!query) return;

  hideSuggestions();
  hideError();
  showLoader();

  try {
    // First geocode the query
    const results = await searchCities(query);
    if (!results || results.length === 0) {
      hideLoader();
      showError(`No results found for "${query}". Please check the city name and try again.`);
      return;
    }

    // Use the top result
    const location = results[0];
    const weather = await fetchWeather(
      location.latitude,
      location.longitude,
      location.timezone || "auto"
    );

    hideLoader();
    renderDashboard(location, weather);
  } catch (err) {
    hideLoader();

    // Comprehensive error handling
    if (err instanceof TypeError && err.message.includes("fetch")) {
      showError("Network error — please check your internet connection and try again.");
    } else {
      showError(err.message || "An unexpected error occurred. Please try again later.");
    }
    console.error("Search error:", err);
  }
});

// Dismiss error
errorClose.addEventListener("click", hideError);

// Close suggestions on outside click
document.addEventListener("click", (e) => {
  if (!e.target.closest(".search")) {
    hideSuggestions();
  }
});

// Keyboard navigation in suggestions
searchInput.addEventListener("keydown", (e) => {
  const items = suggestionsList.querySelectorAll("li");
  if (!items.length) return;

  const activeItem = suggestionsList.querySelector("li.active");
  let activeIdx = activeItem ? Number(activeItem.dataset.index) : -1;

  if (e.key === "ArrowDown") {
    e.preventDefault();
    activeIdx = (activeIdx + 1) % items.length;
  } else if (e.key === "ArrowUp") {
    e.preventDefault();
    activeIdx = activeIdx <= 0 ? items.length - 1 : activeIdx - 1;
  } else if (e.key === "Enter" && activeIdx >= 0) {
    e.preventDefault();
    if (suggestionCache[activeIdx]) {
      selectCity(suggestionCache[activeIdx]);
    }
    return;
  } else if (e.key === "Escape") {
    hideSuggestions();
    return;
  } else {
    return;
  }

  items.forEach((li) => li.classList.remove("active"));
  items[activeIdx].classList.add("active");
  items[activeIdx].scrollIntoView({ block: "nearest" });
});
