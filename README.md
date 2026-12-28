# ORION — AI orchestration

Standalone browser demo by Muhammad Taimoor. Simulate a multi-agent workflow using deterministic steps. Review the draft before approving. No LLM, external calls or real publishing.

## Run
Open index.html, or run `python -m http.server 8080 --bind 127.0.0.1` here and visit http://127.0.0.1:8080. Use sample data. Inputs are in memory and reset on reload.

## Architecture and tests
The form, browser logic and presentation live in index.html. No external dependencies, database, accounts or server API. Run `node test.mjs` with Node 24 for core checks. Browser UI testing is separate.

## Next milestone
Add persisted execution traces and compare model output with the baseline.

## Publishing
Use this folder alone as the root of the orion repository. Optional static hosting can serve index.html. Review visibility and license before publishing. No hosting enabled by this package.
