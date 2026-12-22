"use strict";

const API_ROOT = "https://api.github.com";
const PAGE_SIZE = 100;
const ui = Object.fromEntries([
  "search-form", "username", "search-button", "search-label", "error", "loading", "welcome",
  "results", "profile", "sort", "repo-summary", "repo-error", "repo-list",
  "repo-empty", "load-more", "repo-status", "analytics-status", "analytics-top",
  "analytics-chart-container", "language-chart", "language-list", "download-report", "report-status"
].map(id => [id, document.getElementById(id)]));
const state = { user: null, repos: [], nextPage: 1, hasMore: false, controller: null, version: 0 };
const number = new Intl.NumberFormat();
const date = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });
let languageChart = null;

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
  avatar.crossOrigin = "anonymous";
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

// Count one primary language per fetched repository; null is a separate category.
function calculateLanguageDistribution(repos) {
  const counts = new Map();
  let unknown = 0;
  for (const repo of repos) {
    if (typeof repo.language === "string" && repo.language.trim()) {
      const language = repo.language.trim();
      counts.set(language, (counts.get(language) || 0) + 1);
    } else {
      unknown += 1;
    }
  }
  const languages = [...counts].map(([name, count]) => ({ name, count, unknown: false }));
  languages.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  if (unknown) languages.push({ name: "Unknown (no language detected)", count: unknown, unknown: true });
  return languages;
}

function destroyLanguageChart() {
  if (languageChart) {
    languageChart.destroy();
    languageChart = null;
  }
  ui["analytics-chart-container"].hidden = true;
}

// The text list remains available even when the optional chart library cannot load.
function renderLanguageAnalytics(loading = false) {
  destroyLanguageChart();
  ui["language-list"].replaceChildren();
  ui["analytics-top"].hidden = true;
  const total = state.repos.length;
  if (!total) {
    ui["analytics-status"].textContent = loading ? "Loading repository data…" : "No fetched repositories to analyze.";
    return;
  }
  const entries = calculateLanguageDistribution(state.repos);
  const colors = ["#a697ff", "#60c9ba", "#f2a65a", "#f0749c", "#79b8ff", "#ddc278", "#bf91d6", "#9bc276"];
  const topCount = entries.find(entry => !entry.unknown)?.count;
  const leaders = entries.filter(entry => !entry.unknown && entry.count === topCount);
  ui["analytics-top"].textContent = leaders.length
    ? `Most common ${leaders.length === 1 ? "language" : "languages"}: ${leaders.map(entry => entry.name).join(", ")}`
    : "No primary languages detected.";
  ui["analytics-top"].hidden = false;
  ui["analytics-status"].textContent = `Based on ${number.format(total)} fetched ${total === 1 ? "repository" : "repositories"}.` +
    (state.hasMore ? " Load more to include additional repositories." : " All available pages loaded.");
  const list = document.createDocumentFragment();
  entries.forEach((entry, index) => {
    const item = element("li");
    const swatch = element("span", "language-swatch");
    swatch.style.backgroundColor = entry.unknown ? "#677285" : colors[index % colors.length];
    swatch.setAttribute("aria-hidden", "true");
    const percent = (entry.count / total * 100).toFixed(1);
    item.append(swatch, element("span", "language-name", entry.name),
      element("span", "language-count", `${number.format(entry.count)} · ${percent}%`));
    list.append(item);
  });
  ui["language-list"].replaceChildren(list);

  if (typeof Chart === "undefined") {
    ui["analytics-status"].textContent += " Chart unavailable; the counts are shown below.";
    return;
  }
  try {
    ui["analytics-chart-container"].hidden = false;
    languageChart = new Chart(ui["language-chart"], {
      type: "doughnut",
      data: {
        labels: entries.map(entry => entry.name),
        datasets: [{ data: entries.map(entry => entry.count),
          backgroundColor: entries.map((entry, index) => entry.unknown ? "#677285" : colors[index % colors.length]),
          borderColor: "#121720", borderWidth: 2, hoverOffset: 5 }]
      },
      options: { responsive: true, maintainAspectRatio: false, cutout: "68%",
        plugins: { legend: { display: false }, tooltip: { callbacks: {
          label: context => `${context.label}: ${context.raw} (${(context.raw / total * 100).toFixed(1)}%)`
        } } } }
    });
  } catch (error) {
    destroyLanguageChart();
    ui["analytics-status"].textContent += " Chart unavailable; the counts are shown below.";
  }
}

// Capture existing images before any asynchronous work or another search can change them.
function captureReportImages() {
  let avatar = null;
  let chart = null;
  try {
    const image = ui.profile.querySelector("img");
    if (image && image.complete && image.naturalWidth) {
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 192;
      canvas.getContext("2d").drawImage(image, 0, 0, 192, 192);
      avatar = canvas.toDataURL("image/png");
    }
  } catch (error) { /* An unavailable or cross-origin image is optional. */ }
  try {
    if (languageChart) {
      languageChart.update("none"); // Capture the completed chart, not an animation frame.
      chart = ui["language-chart"].toDataURL("image/png");
    }
  } catch (error) { /* The text distribution remains available without the chart. */ }
  return { avatar, chart };
}

function repositoryUrl(repo) {
  return `https://github.com/${encodeURIComponent(repo.owner.login)}/${encodeURIComponent(repo.name)}`;
}

// Build the PDF from a fixed snapshot. AutoTable wraps text and paginates tables.
function createPortfolioReport(snapshot) {
  if (typeof jspdf === "undefined" || !jspdf.jsPDF) throw new Error("PDF libraries could not be loaded. Check your connection and reload the page.");
  const doc = new jspdf.jsPDF({ unit: "pt", format: "a4" });
  if (typeof doc.autoTable !== "function") throw new Error("The PDF table library could not be loaded. Check your connection and reload the page.");
  const { user, repos, images, generatedAt, loading, hasMore } = snapshot;
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 42;
  let y = 42;
  const safe = (value, fallback = "Not provided") => value == null || String(value).trim() === "" ? fallback : String(value);
  const sum = key => {
    const known = repos.filter(repo => Number.isFinite(repo[key]));
    const total = known.reduce((value, repo) => value + repo[key], 0);
    return known.length === repos.length ? number.format(total) : `${number.format(total)} (some counts unavailable)`;
  };
  const baseTable = {
    theme: "striped", margin: { left: margin, right: margin, top: 42, bottom: 44 },
    styles: { font: "helvetica", fontSize: 9, cellPadding: 6, overflow: "linebreak", textColor: [39, 47, 62] },
    headStyles: { fillColor: [55, 49, 91], textColor: [255, 255, 255], fontStyle: "bold" },
    alternateRowStyles: { fillColor: [245, 246, 250] }
  };
  function table(title, head, body, extra = {}) {
    ensureSpace(90); // Keep the heading with at least the start of the table.
    doc.autoTable({ ...baseTable, startY: y, head: [[{ content: title, colSpan: head.length }], head], body, ...extra });
    y = doc.lastAutoTable.finalY + 18;
  }
  function ensureSpace(height) {
    if (y + height > pageHeight - 44) { doc.addPage(); y = 42; }
  }
  doc.setFillColor(32, 28, 52);
  doc.rect(0, 0, pageWidth, 112, "F");
  doc.setTextColor(192, 180, 255);
  doc.setFont("helvetica", "bold"); doc.setFontSize(10);
  doc.text("GITHUB PROFILE EXPLORER", margin, 36);
  doc.setTextColor(255, 255, 255); doc.setFontSize(22);
  doc.text("Portfolio Report", margin, 64);
  doc.setFont("helvetica", "normal"); doc.setFontSize(9);
  doc.text(`Generated ${generatedAt.toLocaleString()}`, margin, 86);
  if (images.avatar) {
    try { doc.addImage(images.avatar, "PNG", pageWidth - margin - 64, 24, 64, 64); } catch (error) { /* Continue without avatar. */ }
  }
  y = 132;
  const profileUrl = `https://github.com/${encodeURIComponent(user.login)}`;
  table("Developer profile", ["Field", "Details"], [
    ["Name", safe(user.name, safe(user.login))], ["GitHub username", `@${safe(user.login)}`],
    ["Profile URL", profileUrl], ["Bio", safe(user.bio, "No bio provided.")],
    ["Location", safe(user.location, "Location not shared.")],
    ["Followers", safe(user.followers)], ["Following", safe(user.following)],
    ["Total public repositories", safe(user.public_repos)], ["Fetched repositories", number.format(repos.length)],
    ["Stars across fetched repositories", sum("stargazers_count")], ["Forks across fetched repositories", sum("forks_count")]
  ], { columnStyles: { 0: { cellWidth: 170 } } });

  const distribution = calculateLanguageDistribution(repos);
  const limitations = `Based on ${repos.length} fetched public repositories out of ${safe(user.public_repos, "an unknown number of")} reported public repositories. ` +
    `${loading ? "A repository request was still in progress. " : hasMore ? "More repository pages were available. " : ""}` +
    "Each repository contributes its primary language, not lines of code. Unknown languages are included in percentages. Counts may change on GitHub.";
  table("Scope and limitations", ["Report scope"], [[limitations]]);
  table("Programming language distribution", ["Primary language", "Repositories", "Share of fetched"],
    distribution.length ? distribution.map(entry => [entry.name, String(entry.count), `${(entry.count / repos.length * 100).toFixed(1)}%`]) : [["No fetched repositories to analyze.", "-", "-"]],
    { columnStyles: { 1: { cellWidth: 85 }, 2: { cellWidth: 105 } } });
  if (images.chart && repos.length) {
    ensureSpace(190);
    doc.setFont("helvetica", "bold"); doc.setTextColor(55, 49, 91); doc.setFontSize(12);
    doc.text("Programming language analytics chart", margin, y); y += 12;
    try { doc.addImage(images.chart, "PNG", margin, y, 160, 160); y += 172; }
    catch (error) { doc.setFontSize(9); doc.text("Chart image unavailable; see the distribution table above.", margin, y + 12); y += 28; }
  } else if (repos.length) {
    table("Programming language analytics chart", ["Chart"], [["Chart image unavailable; see the distribution table above."]]);
  }
  const ranked = [...repos].sort((a, b) => (b.stargazers_count || 0) - (a.stargazers_count || 0) || a.name.localeCompare(b.name));
  const rows = items => items.map(repo => [safe(repo.name), safe(repo.description, "No description provided."),
    safe(repo.language, "Unknown"), safe(repo.stargazers_count), safe(repo.forks_count), repositoryUrl(repo)]);
  const columns = ["Repository", "Description", "Language", "Stars", "Forks", "GitHub link"];
  const repoOptions = { columnStyles: { 0: { cellWidth: 75 }, 1: { cellWidth: 130 }, 2: { cellWidth: 60 }, 3: { cellWidth: 40 }, 4: { cellWidth: 40 }, 5: { cellWidth: "auto" } },
    didDrawCell: data => {
      if (data.section === "body" && data.column.index === 5 && data.row.raw[5] && data.row.raw[5].startsWith("https://github.com/")) {
        doc.link(data.cell.x, data.cell.y, data.cell.width, data.cell.height, { url: data.row.raw[5] });
      }
    }
  };
  const empty = [["No fetched repositories", "-", "-", "-", "-", "-"]];
  table("Top five fetched repositories by stars", columns, ranked.length ? rows(ranked.slice(0, 5)) : empty, repoOptions);
  table("All fetched repositories", columns, ranked.length ? rows(ranked) : empty, repoOptions);
  const pages = doc.internal.getNumberOfPages();
  for (let page = 1; page <= pages; page++) {
    doc.setPage(page); doc.setDrawColor(222, 225, 234); doc.line(margin, pageHeight - 31, pageWidth - margin, pageHeight - 31);
    doc.setFont("helvetica", "normal"); doc.setFontSize(8); doc.setTextColor(105, 112, 128);
    doc.text(`GitHub Portfolio - @${user.login}`, margin, pageHeight - 18);
    doc.text(`Page ${page} of ${pages}`, pageWidth - margin, pageHeight - 18, { align: "right" });
  }
  return doc;
}

async function downloadPortfolioReport() {
  if (!state.user || ui["download-report"].disabled) return;
  const version = state.version;
  const snapshot = { user: { ...state.user }, repos: state.repos.map(repo => ({ ...repo, owner: { ...repo.owner } })),
    images: captureReportImages(), generatedAt: new Date(), loading: ui["load-more"].disabled, hasMore: state.hasMore };
  ui["download-report"].disabled = true;
  ui["report-status"].textContent = "Generating PDF report…";
  try {
    // Let the browser paint the status before synchronous PDF generation begins.
    await new Promise(resolve => setTimeout(resolve, 0));
    if (version !== state.version) return;
    const doc = createPortfolioReport(snapshot);
    doc.save(`${snapshot.user.login}_Portfolio_Report.pdf`);
    if (version === state.version) ui["report-status"].textContent = "Report download started.";
  } catch (error) {
    if (version === state.version) ui["report-status"].textContent = error.message || "Could not generate the report. Please try again.";
  } finally {
    if (version === state.version || (state.user && !ui.results.hidden)) ui["download-report"].disabled = false;
  }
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
    renderLanguageAnalytics();
    ui["repo-empty"].hidden = state.repos.length !== 0;
    ui["load-more"].hidden = !hasNext;
    ui["load-more"].textContent = "Load more repositories";
    ui["repo-status"].textContent = hasNext ? "Load more to include additional repositories in your results." : "All available public repositories loaded.";
  } catch (error) {
    if (error.name === "AbortError" || version !== state.version) return;
    showError(ui["repo-error"], error.message);
    if (!state.repos.length) ui["analytics-status"].textContent = "Repository data could not be loaded. Retry to see analytics.";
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
    ui["report-status"].textContent = "";
    ui.welcome.hidden = !ui.results.hidden;
    if (ui["load-more"].disabled) {
      ui["repo-list"].setAttribute("aria-busy", "false");
      ui["load-more"].disabled = false;
      ui["load-more"].hidden = false;
      ui["load-more"].textContent = "Retry loading repositories";
      ui["repo-status"].textContent = "Repository loading cancelled. You can retry below.";
      if (!state.repos.length) ui["analytics-status"].textContent = "Repository loading cancelled. Retry to see analytics.";
    }
    showError(ui.error, "Enter a valid username: 1–39 letters or numbers, with optional single hyphens between them.");
    ui.username.setAttribute("aria-invalid", "true");
    ui.username.focus();
    return;
  }
  ui.username.removeAttribute("aria-invalid");
  state.controller?.abort();
  destroyLanguageChart();
  ui["download-report"].disabled = true;
  ui["report-status"].textContent = "";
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
    ui["download-report"].disabled = false;
    renderRepositories();
    renderLanguageAnalytics(true);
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
ui["download-report"].addEventListener("click", downloadPortfolioReport);
ui.username.addEventListener("input", () => {
  ui.username.removeAttribute("aria-invalid");
  showError(ui.error);
});
