# Contributing

Thanks for helping. The most useful thing you can send is a case where the tracker and your profile disagree: a pull request that the checker says counts but never gave you the badge, or the other way round. Open an issue with the link and what your profile shows. That is how the rules get more precise.

## Working on the code

* Node.js 18 or newer for the CLI, Node.js 24 for the tests. There are no runtime dependencies.
* `src/` holds the shared logic. The Action (`action/index.mjs`), the CLI (`cli.mjs`) and the web page (`site/app.mjs`) all import it, so a fix lands everywhere.
* `npm test` runs the unit tests with Node's built in test runner. They replay recorded API answers from `tests/fixtures`, so they never touch the network.
* `npx playwright test` builds the page and tests it at desktop and phone sizes with mocked API answers.
* `node scripts/build-site.mjs && node scripts/serve.mjs` serves the page on http://localhost:4173/.
* `GITHUB_TOKEN=... node scripts/record-fixtures.mjs` refreshes the recorded fixtures.

## Rules for changes

* Keep claims honest. If GitHub does not document something, say how it was found (real commits, real profiles) and keep the wording careful.
* Do not add anything that helps fake activity: no scripts that open throwaway pull requests, no star exchanges, no sock puppets. Pull requests like that are closed.
* Add or update a test for every rule change.
* Plain, friendly English in user facing text.
