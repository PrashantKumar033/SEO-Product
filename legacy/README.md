# Preserved v0.4.0 application

The original `src/`, `public/`, `engines/`, operator scripts, tests and SQLite database stay at their original paths to preserve working start commands and imports. `npm start` still starts the loopback-only legacy app. They are not used for production account or database storage. New services live in `apps/` and `packages/`. Do not run the SQLite app against an imported PostgreSQL database or delete it before production acceptance and retention review.
