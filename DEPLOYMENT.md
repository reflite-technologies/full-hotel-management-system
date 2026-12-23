# Railway deployment

This repository deploys as one service: the backend serves the public site at
`/`, the hotel application under `/FRONTEND/`, and the database-backed health
check at `/api/health`. GitHub stores the source; Railway builds and hosts the
app and frontend from the root `Dockerfile`.

1. In Railway, create a project and add a MySQL service with a clean database.
   Temporarily enable its public TCP proxy so you can import the baseline from
   the repository root:

   ```sh
   mysql --host=PUBLIC_HOST --port=PUBLIC_PORT --user=MYSQLUSER -p MYSQLDATABASE \
     < backend/database/schema.sql
   ```

   Replace the placeholders with the MySQL service's public TCP proxy details;
   `-p` prompts for the password.
   Disable public database access when the import is complete. This file
   contains table definitions, indexes, and constraints only; it does not
   import application records. Do not import the old database dump into
   production unchanged.
2. Add a service from this GitHub repository and use the repository root as
   the service root. Railway detects the root `Dockerfile`.
3. Generate a public Railway domain. Add these variables to the app service,
   using Railway's variable reference picker for the MySQL service values:
   - `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`
   - `JWT_SECRET` (a long, randomly generated secret)
   - `FRONTEND_URL` and `CORS_ORIGINS` (the app's public HTTPS origin)
   - `MIGRATE_ON_STARTUP=false`

   Configure secrets in Railway, not in source control. `PORT` is provided by
   Railway; the container listens on it. See [backend/.env.example](backend/.env.example)
   for optional email and M-Pesa settings.
4. Set the Railway service's pre-deploy command to `npm run migrate`. The
   Docker image's working directory is `/app/backend`, so this applies the
   incremental migrations before each release. Keep
   `MIGRATE_ON_STARTUP=false` so application replicas do not run migrations
   independently at startup.
   Set `FRONTEND_URL` and `CORS_ORIGINS` to the exact public origin (for
   example, `https://your-service.up.railway.app`) and set the Railway health
   check path to `/api/health`.
5. After the first successful deployment, create the initial Super Admin from
   the Railway service shell. Temporarily set `SUPER_ADMIN_NAME`,
   `SUPER_ADMIN_EMAIL`, and `SUPER_ADMIN_PASSWORD` as Railway variables, then
   run:

   ```sh
   npm run create-super-admin
   ```

   Use a unique password of at least 12 characters and remove these three
   variables after the account is created. This command creates a Super Admin
   only through the server-side script; there is no public Super Admin
   registration endpoint.
6. Verify `/`, `/FRONTEND/LOG-IN%20PAGE/log-in_page.html`, and `/api/health` on
   the deployed HTTPS origin. The health check succeeds only when the database
   is reachable.

## Local Wi-Fi access

You can run the app on one computer and open it from other devices on the same
trusted Wi-Fi network. The computer running the app must stay on and connected
while other devices use it.

1. Install Node.js and MySQL on the computer that will host the app. Configure
   `backend/.env` with that computer's local MySQL credentials. Keep
   `DB_HOST=localhost` when MySQL runs on the same computer.
2. Set `HOST=0.0.0.0` and `PORT=5000` in `backend/.env`. Install dependencies
   and start the backend from the project root:

   ```sh
   npm ci --prefix backend
   npm start --prefix backend
   ```

   The backend runs the database migrations on startup by default. Keep the
   existing database setup and credentials in place; other devices do not need
   direct database access.
3. Find the host computer's Wi-Fi IPv4 address (on Linux, run `hostname -I` and
   use its Wi-Fi address). On each other device, open
   `http://<host-wifi-ip>:5000/` in a browser, replacing the placeholder with
   that address.
4. If the page cannot be reached, allow inbound TCP port 5000 in the host
   computer's firewall for its private network, and confirm the router does not
   isolate Wi-Fi clients. Do not expose this port to the public internet.

For password-reset links sent by email to work on the local network, set
`FRONTEND_URL` in `backend/.env` to `http://<host-wifi-ip>:5000`. The IP should
be kept stable on the local network if you rely on emailed links.

## Pre-launch checks

- Confirm Railway has injected all required secrets and database settings.
- Run `npm test --prefix backend` before deploying.
- Verify email delivery and, if enabled, M-Pesa callbacks against the live
  provider before accepting real payments.
- Configure automated database backups before storing production data.
