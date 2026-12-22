# Test report — December 22, 2026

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
