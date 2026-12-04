# Project: Fastify Demo

Official Fastify demo: a REST API for tasks and users with session auth, file uploads, and Swagger docs.

## Tech Stack
- Runtime: Node.js (CI tests 22 and 24), ES modules (`"type": "module"`)
- Framework: Fastify 5 with `@fastify/autoload`, TypeBox type provider
- Database: MySQL 8.4 via Knex (`mysql2`), SQL migrations run by Postgrator
- Test runner: Node built-in test runner (`tsx --test`) with `c8` coverage
- Package manager: npm (`.npmrc`: `ignore-scripts=true`, `min-release-age=7`)
- Language: TypeScript 6 (extends `fastify-tsconfig`)

## Commands
- `npm run dev`        — start development server (tsx, loads `.env`)
- `npm test`           — seed DB, then run test suite with coverage
- `npm run test:run`   — run tests only (no seed/coverage)
- `npm run lint`       — run ESLint (neostandard); `npm run lint:fix` to autofix
- `npm run build`      — compile with `tsc` to `dist/`
- `npm start`          — build and run `dist/server.js`
- No separate formatter; ESLint (neostandard) handles style
- DB: `npm run db:create | db:migrate | db:seed | db:drop`; `docker compose up -d` starts MySQL

## Code Conventions
- camelCase for variables/functions, kebab-case for file names, PascalCase for schema constants (`TaskSchema`)
- Plugins use default exports; schemas use named exports
- Relative imports include the `.js` extension (ESM)
- Errors via `@fastify/sensible` (`fastify.httpErrors`, `reply.*`) and the central error handler in `src/app.ts`
- async/await throughout
- No semicolons, space before function parens (neostandard style)
- Request/response validation with TypeBox schemas; tag routes for Swagger

## Architecture
- `src/app.ts` autoloads, in order: `plugins/external`, `plugins/app`, then `routes`
- `src/plugins/external/` — third-party Fastify plugins (cors, helmet, knex, session, swagger, rate-limit, env, ...)
- `src/plugins/app/` — app-level decorators: repositories (`tasks`, `users`), `authorization`, `file-manager`, `password-manager`
- `src/routes/` — HTTP routes by feature (`api/auth`, `api/tasks`, `api/users`, `home.ts`), with `autohooks.ts` for shared hooks
- `src/schemas/` — TypeBox schemas shared across routes
- `migrations/` — numbered `NNN.do.*.sql` / `NNN.undo.*.sql` files
- `test/` — mirrors `src` (`app`, `plugins`, `routes`), shared setup in `test/helper.ts`
- Pattern: repository pattern exposed as Fastify decorators (e.g. `fastify.tasksRepository`)

## Off-Limits (never modify these)
- `dist/` — build output, do not edit
- `node_modules/` — third-party code
- `.env` files — use environment variables or a secrets manager (edit `.env.example` only for new keys)
- `migrations/` existing files — add new numbered migrations, never edit existing ones

## Important Context
- `NODE_ENV` must stay `production` in `.env`; `CAN_CREATE_DATABASE`, `CAN_DROP_DATABASE`, `CAN_SEED_DATABASE` guard destructive DB scripts
- Tests need a running MySQL and a populated `.env`; `RATE_LIMIT_MAX=4` is intentionally low for tests
- Sessions use cookies (`COOKIE_SECRET`, `COOKIE_NAME`, `sameSite: 'lax'`)
- Upstream: https://github.com/fastify/demo (see `src/plugins/README.md` and `src/routes/README.md`)
