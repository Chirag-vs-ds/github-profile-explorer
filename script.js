"use strict";

const API_ROOT = "https://api.github.com";
const PAGE_SIZE = 100;
const ui = Object.fromEntries([
  "search-form", "username", "search-button", "search-label", "error", "loading", "welcome",
  "results", "profile", "sort", "repo-summary", "repo-error", "repo-list",
  "repo-empty", "load-more", "repo-status"
].map(id => [id, document.getElementById(id)]));
const state = { user: null, repos: [], nextPage: 1, hasMore: false, controller: null, version: 0 };
const number = new Intl.NumberFormat();
const date = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });

// Every piece of API text is inserted as text, never interpreted as HTML.
function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function externalLink(text, url, className) {
  const link = element("a", className, text);
  link.href = url;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  return link;
}

function showError(target, message = "") {
  target.textContent = message;
  target.hidden = !message;
}

async function fetchGitHub(path, signal) {
  let response;
  try {
    response = await fetch(`${API_ROOT}${path}`, {
      signal,
      headers: { Accept: "application/vnd.github+json" }
    });
  } catch (error) {
    if (error.name === "AbortError") throw error;
    throw new Error("Couldn’t connect to GitHub. Check your internet connection and try again.");
  }
  if (!response.ok) {
    if (response.status === 404) throw new Error("That GitHub profile or resource couldn’t be found. Check the username and try again.");
    if (response.status === 403 || response.status === 429) {
      const remaining = response.headers.get("x-ratelimit-remaining");
      const retry = response.headers.get("retry-after");
      if (remaining === "0" || response.status === 429 || retry) {
        const reset = Number(response.headers.get("x-ratelimit-reset"));
        // A secondary limit's Retry-After takes priority over the hourly quota reset.
        const retrySeconds = retry && /^\d+$/.test(retry) ? Number(retry) : null;
        const retryDate = retry && retrySeconds === null ? Date.parse(retry) : NaN;
        let when = " Please wait a few minutes before trying again.";
        if (retrySeconds !== null) when = ` Try again in ${retrySeconds} seconds.`;
        else if (Number.isFinite(retryDate)) when = ` Try again after ${new Date(retryDate).toLocaleString()}.`;
        else if (reset > 0 && Number.isFinite(reset)) when = ` Try again after ${new Date(reset * 1000).toLocaleString()}.`;
        throw new Error(`GitHub’s API rate limit has been reached.${when}`);
      }
      throw new Error("GitHub refused this request. Access may be restricted or temporarily limited. Please try again later.");
    }
    throw new Error(`GitHub returned an error (${response.status}). Please try again later.`);
  }
  try {
    return { data: await response.json(), hasNext: /rel="next"/.test(response.headers.get("link") || "") };
  } catch (error) {
    if (error.name === "AbortError") throw error;
    throw new Error("GitHub returned an unreadable response. Please try again.");
  }
}

function renderProfile(user) {
  const avatar = element("img", "avatar");
  // Build trusted GitHub URLs rather than inserting arbitrary API-provided URLs.
  avatar.src = `https://avatars.githubusercontent.com/u/${encodeURIComponent(user.id)}?s=192`;
  avatar.alt = `${user.login}’s avatar`;
  avatar.width = 94;
  avatar.height = 94;
  const profileUrl = `https://github.com/${encodeURIComponent(user.login)}`;
  const stats = element("dl", "stats");
  for (const [label, value] of [["Followers", user.followers], ["Following", user.following], ["Repositories", user.public_repos]]) {
    const group = element("div");
    group.append(element("dt", "", label), element("dd", "", number.format(value)));
    stats.append(group);
  }
  ui.profile.replaceChildren(
    avatar, element("h2", "profile-name", user.name || user.login),
    externalLink(`@${user.login}`, profileUrl, "profile-login"),
    element("p", "bio", user.bio || "No bio provided."),
    element("p", "location", user.location ? `Location · ${user.location}` : "Location not shared"),
    stats, externalLink("View on GitHub ↗", profileUrl, "profile-link")
  );
}

function renderRepositories() {
  const sorted = [...state.repos].sort((a, b) => {
    const difference = ui.sort.value === "stars"
      ? b.stargazers_count - a.stargazers_count
      : new Date(b.updated_at) - new Date(a.updated_at);
    return difference || a.name.localeCompare(b.name);
  });
  const cards = document.createDocumentFragment();
  for (const repo of sorted) {
    const card = element("article", "repo-card");
    const heading = element("h3");
    const repoUrl = `https://github.com/${encodeURIComponent(repo.owner.login)}/${encodeURIComponent(repo.name)}`;
    heading.append(externalLink(`${repo.name} ↗`, repoUrl));
    const meta = element("div", "repo-meta");
    meta.append(
      element("span", "language", repo.language || "No language detected"),
      element("span", "", `★ ${number.format(repo.stargazers_count)} stars`),
      element("span", "", `⑂ ${number.format(repo.forks_count)} forks`)
    );
    card.append(heading, element("p", "", repo.description || "No description provided."), meta,
      element("div", "updated", `Updated ${date.format(new Date(repo.updated_at))}${repo.fork ? " · Fork" : ""}${repo.archived ? " · Archived" : ""}`));
    cards.append(card);
  }
  ui["repo-list"].replaceChildren(cards);
  ui["repo-summary"].textContent = `${number.format(state.repos.length)} of ${number.format(state.user.public_repos)} public repositories loaded · Sorting applies to loaded repositories.`;
}

async function loadRepositories(version) {
  ui["load-more"].disabled = true;
  ui["repo-status"].textContent = "Loading repositories…";
  ui["repo-list"].setAttribute("aria-busy", "true");
  ui["repo-empty"].hidden = true;
  showError(ui["repo-error"]);
  try {
    const { data, hasNext } = await fetchGitHub(
      `/users/${encodeURIComponent(state.user.login)}/repos?type=owner&sort=updated&direction=desc&per_page=${PAGE_SIZE}&page=${state.nextPage}`,
      state.controller.signal
    );
    if (version !== state.version) return;
    // A repository can shift pages if it is updated during browsing. Avoid duplicates.
    const knownIds = new Set(state.repos.map(repo => repo.id));
    state.repos.push(...data.filter(repo => !knownIds.has(repo.id)));
    state.nextPage += 1;
    state.hasMore = hasNext;
    renderRepositories();
    ui["repo-empty"].hidden = state.repos.length !== 0;
    ui["load-more"].hidden = !hasNext;
    ui["load-more"].textContent = "Load more repositories";
    ui["repo-status"].textContent = hasNext ? "Load more to include additional repositories in your results." : "All available public repositories loaded.";
  } catch (error) {
    if (error.name === "AbortError" || version !== state.version) return;
    showError(ui["repo-error"], error.message);
    ui["load-more"].hidden = false;
    ui["load-more"].textContent = "Retry loading repositories";
    ui["repo-status"].textContent = "Your loaded repositories are still available.";
  } finally {
    if (version === state.version) {
      ui["load-more"].disabled = false;
      ui["repo-list"].setAttribute("aria-busy", "false");
    }
  }
}

async function searchProfile(event) {
  event.preventDefault();
  const username = ui.username.value.trim();
  // GitHub usernames contain 1–39 letters/digits or single internal hyphens.
  if (!/^[a-z\d](?:[a-z\d]|-(?=[a-z\d])){0,38}$/i.test(username)) {
    // Even an invalid submission supersedes an in-flight search.
    state.controller?.abort();
    state.version += 1;
    state.controller = new AbortController();
    ui.loading.hidden = true;
    ui["search-label"].textContent = "Explore";
    ui.welcome.hidden = !ui.results.hidden;
    if (ui["load-more"].disabled) {
      ui["repo-list"].setAttribute("aria-busy", "false");
      ui["load-more"].disabled = false;
      ui["load-more"].hidden = false;
      ui["load-more"].textContent = "Retry loading repositories";
      ui["repo-status"].textContent = "Repository loading cancelled. You can retry below.";
    }
    showError(ui.error, "Enter a valid username: 1–39 letters or numbers, with optional single hyphens between them.");
    ui.username.setAttribute("aria-invalid", "true");
    ui.username.focus();
    return;
  }
  ui.username.removeAttribute("aria-invalid");
  state.controller?.abort();
  state.controller = new AbortController();
  const version = ++state.version;
  showError(ui.error);
  ui.loading.hidden = false;
  ui.results.hidden = true;
  ui.welcome.hidden = true;
  ui["search-label"].textContent = "Searching…";
  try {
    const { data: user } = await fetchGitHub(`/users/${encodeURIComponent(username)}`, state.controller.signal);
    if (version !== state.version) return;
    state.user = user;
    state.repos = [];
    state.nextPage = 1;
    state.hasMore = false;
    renderProfile(user);
    renderRepositories();
    ui["load-more"].hidden = true;
    ui.results.hidden = false;
    ui.loading.hidden = true;
    await loadRepositories(version);
  } catch (error) {
    if (error.name === "AbortError" || version !== state.version) return;
    showError(ui.error, error.message);
    ui.welcome.hidden = false;
  } finally {
    if (version === state.version) {
      ui.loading.hidden = true;
      ui["search-label"].textContent = "Explore";
    }
  }
}

ui["search-form"].addEventListener("submit", searchProfile);
ui.sort.addEventListener("change", () => { if (state.user) renderRepositories(); });
ui["load-more"].addEventListener("click", () => loadRepositories(state.version));
ui.username.addEventListener("input", () => {
  ui.username.removeAttribute("aria-invalid");
  showError(ui.error);
});
