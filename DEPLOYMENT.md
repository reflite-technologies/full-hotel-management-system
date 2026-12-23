# Deployment

The backend serves the public site at `/`, the hotel application under
`/FRONTEND/`, and the database-backed readiness check at `/api/health`.

## Container deployment

Build the image from the project root:

```sh
docker build -t reflite-hotel-management .
```

Provide production environment variables through the hosting platform's secret
manager. Do not put credentials in the image or commit a `.env` file. Configure
`DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`, `JWT_SECRET`,
`FRONTEND_URL`, and `CORS_ORIGINS`. Configure `EMAIL_USER` and `EMAIL_PASSWORD`
for email features. For live M-Pesa payments, also configure production Daraja
credentials, `MPESA_ENV=production`, the public HTTPS callback URL, and a
random callback token of at least 32 characters. Use `.env.example` as the
variable reference at `backend/.env.example`.

Provision a clean MySQL-compatible database. The SQL dump contains data
inserts, so do not import it into production unchanged; prepare and review a
schema-only baseline first. The incremental migrations require that baseline
schema to exist. Run the migrations once:

```sh
docker run --rm --env-file /path/to/production.env \
  --entrypoint npm reflite-hotel-management run migrate
```

Set `MIGRATE_ON_STARTUP=false` in the long-running service after the migration
step. The container listens on `PORT` (default `5000`); configure the platform
to route public HTTPS traffic to that port. The health check returns success
only while the database is reachable.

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

- Confirm the platform has injected all required secrets and database settings.
- Verify `/`, `/FRONTEND/LOG-IN%20PAGE/log-in_page.html`, and `/api/health` on
  the deployed HTTPS origin.
- Set `CORS_ORIGINS` to the exact origin(s) that host the frontend.
- Verify email delivery and, if enabled, M-Pesa callbacks against the live
  provider before accepting real payments.
- Run `npm test --prefix backend` before building the release image.
- Configure automated database backups and persistent storage for any
  deployment-managed user uploads.
