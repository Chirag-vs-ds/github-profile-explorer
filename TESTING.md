# Test report — December 22, 2026

## Complete project review — December 22, 2026

### Results from this review

| Check | Result and evidence |
| --- | --- |
| JavaScript syntax | **Pass:** `node --check script.js`. This does not inspect a browser console. |
| Controlled regression suite | **Pass:** 31 tests passed, 3 optional live tests skipped in the normal run. Uses a minimal DOM harness and controlled responses, not a browser. |
| Valid and invalid usernames | **Pass:** controlled input and HTTP error cases; live `octocat`, `torvalds`, `ghost`, and a nonexistent username succeeded before the rate limit was reached. |
| Loading, errors, and rate limits | **Pass:** controlled network, 404, 403, 429, Retry-After, loading and retry cases. A real subsequent GitHub rate-limit response also displayed a reset message. |
| Zero repositories and missing data | **Pass:** controlled empty/missing language cases and live `ghost`; real PDF samples covered missing bio, missing images, and absent repository descriptions. |
| More than 100 repositories | **Pass:** live `sindresorhus` fetched two pages, verified unique IDs, analytics totals and three API requests. A separate PDF sample included 200 fetched repositories. |
| Language percentages and repeated searches | **Pass in harness:** counts, unknown-language denominator, ties, chart replacement, and late-response protection. Chart.js drawing was not exercised in a browser. |
| PDF generation, pagination and links | **Pass for generated files:** actual jsPDF 4.2.1 and AutoTable 5.0.9 generated reports for `octocat` (2 pages), `torvalds` (3), `ghost` (2), and `sindresorhus` (13). PyMuPDF inspected all pages, extracted content, verified page numbers and checked every fetched repository's link annotation. Values are point-in-time snapshots. |
| Actual PDF download and canvas capture | **Not verified in a browser:** a harness verified the requested filename and save call; one PDF used an independently generated chart image from real fetched data to check placement. No browser download dialog or Chart.js canvas capture was tested. |
| Mobile responsiveness and browser console | **Not verified:** browser and native-app automation hosts were unavailable. CSS was reviewed, but no mobile viewport or browser-console check was executed. |

The normal suite passed with **31 passed, 0 failed, 3 skipped**. Earlier in this review, all three optional live cases passed in separate runs. A subsequent combined live run returned **31 passed, 3 failed** because GitHub reported the unauthenticated API rate limit had been reached; the app displayed the reset message. The initial sandboxed live attempts also failed because outbound network access was blocked. These outcomes are separate from the controlled regression results.

### Fixes in this review

- Clear a pending report's progress message if an invalid submission cancels that report.
- Say the report download **started**, rather than asserting that the browser saved it.
- Make the test harness honor HTML's initial `disabled` attribute and add checks for report cancellation, chart replacement after rapid searches, a live empty profile, and a live profile with more than 100 repositories.

### Remaining limitations

- Live GitHub requests may remain rate-limited until GitHub's reset time; the limit may be shared by users on the same public IP.
- Mobile layout, browser console, actual browser downloads, the actual Chart.js canvas capture, and cross-browser behavior remain unverified in this review.
- The PDF's built-in font does not support all Unicode scripts. Requests have no application-level timeout. Analytics and rankings cover only fetched repositories, and changes during GitHub pagination can cause omissions.

No changes were pushed during this review.

## Portfolio report checks

- `node --check script.js` and the automated suite ran after the report changes: 29 tests passed; one opt-in live GitHub test was skipped in that run. Report tests cover the disabled HTML button, missing PDF libraries, saving the expected filename, language percentages, repository links, and no extra API requests in the test harness.
- Generated PDFs using the actual pinned jsPDF 4.2.1 and AutoTable 5.0.9 libraries and live public GitHub data for `octocat` (8 fetched repositories, 2 pages), `torvalds` (13, 3 pages), and `ghost` (0, 2 pages). These counts are snapshots and may change.
- Rendered and visually inspected every page using PyMuPDF. Checked page numbers, wrapped repository details, missing bio and image handling, an empty repository set, and table placement. Also extracted text and checked page bounds and repository link annotations.
- The octocat sample included its fetched avatar and an illustrative chart image generated separately from that profile's real repository data to verify PDF image placement. The other samples exercised the chart-unavailable path. This did not test Chart.js canvas capture in a browser.
- Browser clicking, the native download dialog, CDN script execution in a browser, and non-Latin font rendering have not been verified end to end. The report uses built-in Helvetica, which has limited Unicode coverage.

## Executed checks

- `node --check script.js`: passed, no JavaScript syntax errors.
- `node --test tests/app.test.cjs`: 23 tests passed after fixes. Uses Node's built-in test runner, controlled fetch responses and a minimal DOM implementation. No dependencies installed. These are logic/DOM-contract checks, not browser end-to-end tests.
- Initial regression run: 17 passed, 3 failed. The failures reproduced ignored Retry-After, invalid submissions leaving a pending request active, and AbortError being converted to a JSON error. All three pass after fixes.
- Live read-only GitHub requests outside the network sandbox: `octocat` profile returned HTTP 200; its public repositories endpoint returned HTTP 200 and 8 repositories; `profile-explorer-test-404-938472019` returned HTTP 404. These were Node HTTP checks, not browser fetch/CORS checks. No real quota exhaustion attempted.
- Chrome desktop screenshot at localhost:8000: welcome screen rendered without visible clipping at the observed desktop size. This observation preceded the fixes. Subsequent interactive checks were blocked by inconsistent native window targeting; the browser automation host was unavailable.

## Automated coverage

| Area | Executed cases | Result |
| --- | --- | --- |
| Input | Empty, whitespace, URL, punctuation, Unicode, invalid hyphens, overlong input; valid single character, digit, hyphenated, mixed case, 39-character and trimmed names | Pass |
| Profile | Fields, missing name/bio/location fallbacks, zero repositories | Pass |
| Errors | 404, offline fetch rejection, 503, ordinary 403, unreadable JSON | Pass |
| Rate limits | 403 quota exhaustion, 429, Retry-After seconds/date, malformed header fallback | Pass |
| Loading | Profile and repository requests held pending, busy flags, cleanup, retry | Pass |
| Pagination | Next-page header, page numbering, cross-page duplicate removal, failed-page retry preserving cards | Pass |
| Sorting | Descending stars/updated dates, equal-star name tie-break, original array preserved | Pass |
| Repeated searches | Late profile/repository responses, abort signals, invalid submission during either phase, retry after cancellation, success → failure → recovery | Pass |
| Safe rendering | HTML-like payloads in profile/repository fields stay literal; constructed links use GitHub HTTPS origin and noopener/noreferrer | Pass |
| Structure | Unique HTML IDs, all JS UI references exist, search label updated without replacing button markup | Pass |

## Fixes

1. Invalid submissions cancel pending work, invalidate stale responses, clear loading state, and allow cancelled repository requests to be retried.
2. Rate-limit messages prioritize Retry-After and include a date when reporting absolute reset times.
3. JSON parsing preserves AbortError.
4. Search state updates target a dedicated label, preserving the mobile-hidden arrow and its accessibility attributes.
5. Removed maxlength so pasted overlong usernames are validated instead of silently truncated into a different username. Connected validation errors to the input's accessible description.
6. Repository heading controls can wrap on narrow screens. Mobile input uses 16px text to avoid the common focus-zoom trigger on iOS. These CSS changes were reviewed, not device-verified.

## Remaining limits

- Mobile/tablet layout, zoom, keyboard navigation, screen readers, and Firefox/Safari remain unverified in a real browser. Responsive CSS breakpoints were reviewed; no automated layout pass is claimed.
- No browser-console capture or post-fix interactive browser run was completed. The Node suite found no uncaught application errors in covered cases.
- Security review covered DOM injection and outbound link construction, not a comprehensive security audit. Test payloads ran in the DOM harness, not a browser.
- Fetch has no application-level timeout: a connection that never settles can remain loading until another submission cancels it or the browser fails it.
- GitHub offset pagination is a changing snapshot. Deduplication prevents repeated cards, but concurrent repository changes can still cause omissions. Sorting intentionally covers only loaded repositories.

No production dependencies, API keys, or application mock data were introduced. Nothing was pushed to GitHub.
