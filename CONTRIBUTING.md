# Contributing to GitHub Profile Explorer

Thanks for your interest in improving this project! Small, focused changes with clear tests are welcome.

## Before you start

- Check existing issues and pull requests to avoid duplicating work.
- For substantial feature changes, open an issue to discuss the proposed behavior first.
- Never commit personal access tokens, personal data, or generated PDF reports.

## Run the project locally

This is a static HTML, CSS, and JavaScript project, with no build step or required dependencies.

1. Clone or download the repository.
2. Open `index.html` in your browser, or run `python -m http.server 8000` and visit `http://localhost:8000`.
3. Enter a public GitHub username to explore the dashboard. GitHub can rate-limit unauthenticated API requests; see `README.md` and `TESTING.md` for known limitations.

## Make a focused change

- Keep markup in `index.html`, styles in `style.css`, and application behavior in `script.js`.
- Preserve keyboard accessibility, clear loading/error messages, and safe rendering of untrusted API text.
- Do not hardcode GitHub profile data or add API tokens to browser-side code.
- Update `README.md` for user-visible behavior changes.
- Add or adjust regression tests in `tests/app.test.cjs` for behavior changes.

## Check your changes

From the repository root, with Node.js installed:

```sh
node --check script.js
node --test tests/app.test.cjs
```

The suite uses controlled API responses by default; optional live API checks may be skipped or rate-limited. For UI changes, also inspect the application manually at desktop and mobile widths. For PDF changes, download a report and check its contents.

## Open a pull request

1. Create a descriptive branch, such as `fix/retry-message` or `docs/contributing-guide`.
2. Commit only related changes.
3. Open a PR into `main` explaining **what changed**, **why it matters**, and **how you tested it**.
4. Attach screenshots for visible UI changes, and disclose any unrun checks or limitations.

Please keep discussions constructive and reviews respectful. Maintainers may request changes before merging.
