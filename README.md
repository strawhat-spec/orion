# ORION — Workflow review

**Local development version 0.3** · Muhammad Taimoor

A planner, local note ranker, deduplication step, citation checker and reporter produce an auditable workflow. Failed or rejected runs support up to five attempts. Approval is bound to the saved revision.

## Start locally

Use Python 3.12 with SQLite support. Run these commands in this repository.

    python -m venv .venv
    source .venv/bin/activate
    python -m pip install -r requirements.txt
    python server.py

On Windows PowerShell, replace the second command with **.\.venv\Scripts\Activate.ps1**.

Open [the local app](http://127.0.0.1:8104/). Set the PORT environment variable to change the port. Stop with Ctrl+C.

## Workspace pages

- `/` — Workflow studio
- `/runs` — Runs
- `/approvals` — Approvals

## Try it

Start the sample workflow. Reject the draft, edit notes and retry. Approve the new revision and export it.

## Architecture

- server.py serves the frontend and JSON API over loopback.
- service.py implements application logic. schema.sql creates version 1 tables in local-data/orion.db on startup.
- ui.html, app.js and style.css provide the separate frontend.
- Read current state with GET /api/state. Send JSON via POST to /api/runs, /api/retry, /api/decision, /api/trace, /api/export. See test_api.py for examples.
- Run **python -m unittest -v** for real HTTP tests against temporary databases and **node --check app.js** for syntax checks.

## Boundaries

Single-user development server with no accounts, TLS or production isolation. Keep it on loopback. Use trusted sample data. Local data persists unencrypted across restarts. Do not commit local data or environments.

Deterministic test agents only. No LLM calls or external actions. The approval gate controls export, not access to visible text.

## Next milestone

Add an optional local model adapter and evaluate citations.

## Previous demo

The earlier standalone prototype remains in index.html with node test.mjs for its original smoke tests. It runs independently and does not use the new API. Use **python server.py** for the full local version.

## Release boundary

The Python server is the entry point for the local product. The legacy index.html is a separate browser example. Do not expose the loopback development server to public traffic. A public release requires user isolation, resource quotas, persistent storage, backups and monitoring.

Run `python -m unittest -v` and `node --check pages.js` before review.

## Browser unfinished-work recovery

Unsubmitted goal and notes recover after reload. Reopen a rejected or failed run to recover edited retry notes for its exact revision. Starting or retrying successfully clears the matching draft; Discard draft resets the current form. Drafts are unencrypted, local to the browser profile and not synced. Simultaneous edits to the same draft in multiple tabs may replace each other. Clear local data removes drafts as well as submitted records. Use only non-sensitive sample data.
