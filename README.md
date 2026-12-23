# GitHub Profile Explorer

GitHub Profile Explorer is a frontend-only web application for exploring public GitHub profiles and their repositories. Enter a username to view profile details, browse repository cards, and sort the repositories you have loaded.

The application calls the GitHub REST API directly from the browser and loads Chart.js, jsPDF, and jsPDF-AutoTable from a CDN. It does not require an account, API key, backend, database, package installation, or build step.


## Live Demo Link
https://chirag-vs-ds.github.io/github-profile-explorer/

## Screenshots

**Profile search and dashboard**

![GitHub Profile Explorer search and profile dashboard](docs/screenshots/profile-search.png)

**Programming language analytics and repositories**

![Language distribution chart and repository cards](docs/screenshots/language-analytics.png)

## Features

- Search for a GitHub profile by username, with client-side input validation.
- View the user's avatar, name, bio, location, followers, following, and public repository count, with fallback text for missing profile details.
- Browse public repository cards with descriptions, primary languages, stars, forks, update dates, and links to GitHub. Forked and archived repositories are labeled.
- Load repositories in pages of up to 100 and see how many are currently loaded.
- Sort loaded repositories by most stars or most recently updated.
- Explore programming language analytics in a Chart.js doughnut chart and a text list with repository counts and percentages; the most common known language or tied languages are highlighted.
- Download a multi-page PDF portfolio report with the loaded profile, repository totals, language analytics, and repository details.
- See loading indicators, empty states, and messages for validation and API errors; retry a failed repository request without discarding already loaded cards.
- Use a responsive dark-themed interface with keyboard focus styles and status announcements.
- Cancel outdated requests and ignore stale responses during repeated searches. API text is rendered with `textContent`.

## Tech stack

- **HTML5** for page structure and semantic elements.
- **CSS3** for styling, layout, and responsive breakpoints.
- **Vanilla JavaScript** with the Fetch API, `async`/`await`, and DOM APIs.
- **GitHub REST API** for public profile and repository data.
- **Chart.js 4.4.7**, loaded from jsDelivr, for the interactive doughnut chart.
- **jsPDF 4.2.1 and jsPDF-AutoTable 5.0.9**, loaded from jsDelivr, for in-browser PDF reports.

## Project structure

```text
GitHub-Profile-Explorer/
├── index.html          # Page structure and search controls
├── style.css           # Dark theme and responsive styles
├── script.js           # API requests, rendering, sorting, and state
├── README.md           # Project documentation
├── TESTING.md          # Recorded test coverage and limitations
├── .gitignore          # Local files excluded from Git
└── tests/
    └── app.test.cjs    # Dependency-free Node.js regression tests
```

## Installation

No packages need to be installed. Obtain a copy of the project files and open the project folder in your editor. You need a modern browser and an internet connection to reach the GitHub API and the library CDN.

Python is optional if you want to serve the files locally. Node.js is optional and only needed to run the included tests.

## Run locally

Open `index.html` in a modern browser. Alternatively, from the project directory, start a static server with Python:

```sh
python -m http.server 8000
```

Open [http://localhost:8000](http://localhost:8000), then stop the server with `Ctrl+C` when finished. You can also use an editor's static-server extension.

1. Enter a GitHub username and select **Explore** or press Enter.
2. Choose **Recently updated** or **Most stars** to sort the repositories currently loaded.
3. If available, select **Load more repositories** to fetch the next page.

### Programming Language Analytics

The chart and accompanying list count the primary language reported by GitHub for each **fetched** public repository, including forks and archived repositories. They do not measure lines of code or all languages in a repository. Repositories without a detected primary language appear as **Unknown** and are included in the percentage denominator, but are not treated as a leading programming language. Percentages are rounded to one decimal place and may not add up to exactly 100%.

Analytics update when a profile is searched or another page is loaded, using repository data already fetched by the app; no additional GitHub requests are made. The chart shows the currently loaded subset, which can change when more pages are fetched. Hover or tap a chart segment to see its count and percentage. The text list remains available if Chart.js cannot load, and no chart is displayed when there are no repositories to analyze.

### Downloadable Portfolio Report

After a profile loads, select **Download Portfolio Report** to save `{username}_Portfolio_Report.pdf`. The report uses a snapshot of the data currently loaded in the dashboard; load more repository pages first if you want them included. It contains profile information, fetched star and fork totals, language counts and percentages, the chart when available, the top five fetched repositories by stars, all fetched repository details and links, and a generation date. Tables wrap and continue across pages, with page numbers in the footer.

The report identifies how many repositories were fetched and explains that language analytics use GitHub's primary language rather than lines of code. If the profile image or chart cannot be captured, the report continues without it; the language distribution table is still included. If the PDF libraries cannot load, an error appears beside the button. The PDF uses jsPDF's built-in Helvetica font, which does not cover every Unicode script; some non-Latin profile or repository text may not render correctly.

## API endpoints

The application makes unauthenticated `GET` requests to:

| Endpoint | Purpose |
| --- | --- |
| `https://api.github.com/users/{username}` | Fetch public profile details. |
| `https://api.github.com/users/{username}/repos` | Fetch the account's public repositories. |

The repository request uses `type=owner`, `sort=updated`, `direction=desc`, `per_page=100`, and `page`. The app checks the response's `Link` header to determine whether another page is available. Requests use the `Accept: application/vnd.github+json` header.

## Error handling

- Empty or invalid usernames are rejected before a request is made.
- A `404` response displays a message that the profile or resource could not be found.
- Network failures, unreadable responses, and other HTTP errors display explanatory messages.
- A `403` response is checked for rate-limit information; a `429` response is treated as a rate limit. When available, `Retry-After` or the rate-limit reset time is included in the message. Other `403` responses show an access error.
- Repository request failures offer a retry and retain the profile and any repositories already loaded. Loading and busy states are cleared when the current request finishes.
- If the Chart.js CDN is unavailable, the analytics counts and percentages remain visible as text.
- PDF generation displays progress and an error message if the PDF libraries are unavailable or generation fails. A blocked or unloaded avatar is omitted.

## API limitations

- GitHub limits unauthenticated API requests, and the quota can be shared by users behind the same public IP address. The app does not provide authentication or an API key.
- Only public data is requested. The application depends on network access and GitHub API availability.
- Sorting applies **only to loaded repositories**. Load all available pages before interpreting the stars order as a ranking of the full set.
- Language analytics also cover **only loaded repositories** and use GitHub's single primary language for each repository, not language breakdowns or lines of code.
- Repository data can change while pages are being fetched. The app removes duplicate IDs across pages, but concurrent updates can still lead to omissions or count differences.
- Requests have no application-level timeout; a stalled request may remain loading until it fails or a new submission cancels it.

## Tests

With Node.js installed, run:

```sh
node --check script.js
node --test tests/app.test.cjs
```

The tests use controlled API responses and a minimal DOM harness; they do not simulate browser layout. See [TESTING.md](TESTING.md) for recorded checks and verification limits.

To include the optional live GitHub checks in PowerShell, run `$env:LIVE_GITHUB_TESTS='1'; node --test tests/app.test.cjs`. These checks make unauthenticated network requests and can fail if GitHub's shared IP rate limit has been reached. In other shells, set `LIVE_GITHUB_TESTS=1` before running the same test command.

The report status confirms that a download was started; the browser controls whether and where the file is saved. PDF output uses the currently fetched snapshot, so a report generated while repositories are still loading can be incomplete.

## Future improvements

These ideas are not currently implemented:

- Add a request timeout and a clear timeout message.
- Add repository name and language filters.
- Add caching to reduce repeated API requests.
- Add browser-based end-to-end and responsive-layout tests.
- Embed fonts with broader Unicode coverage in PDF reports.
