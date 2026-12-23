# Railway deployment

The root Dockerfile builds one Railway service. The backend serves the public
site at `/`, the hotel application under `/FRONTEND/`, and the database-backed
health check at `/api/health`.

## Deploy

1. Push this repository to GitHub. In Railway, create a project and deploy the
   GitHub repository as a service. Keep the service root at the repository
   root so Railway detects `Dockerfile`, and generate a public Railway domain.
2. Add a Railway MySQL service. In the app service's variables, map the
   database variables using Railway's reference picker:

   | App variable | MySQL service variable |
   | --- | --- |
   | `DB_HOST` | `MYSQLHOST` |
   | `DB_PORT` | `MYSQLPORT` |
   | `DB_USER` | `MYSQLUSER` |
   | `DB_PASSWORD` | `MYSQLPASSWORD` |
   | `DB_NAME` | `MYSQLDATABASE` |

3. Initialize a new, empty database once with the schema-only baseline. Enable
   the MySQL service's TCP proxy temporarily, then from a machine with the
   MySQL client installed run the following from the repository root, replacing
   the placeholders with the proxy connection values:

   ```sh
   mysql --host=PUBLIC_HOST --port=PUBLIC_PORT --user=MYSQLUSER \
     --password --database=MYSQLDATABASE < backend/database/schema.sql
   ```

   The client prompts for the password. Do not import the old database dump:
   it contains application records. Disable the TCP proxy after the import.
   The baseline is for a new database and should only be imported once.
4. Add these variables to the app service:

   - `JWT_SECRET`: a long, random secret (generate one locally, for example
     with `openssl rand -base64 48`).
   - `FRONTEND_URL` and `CORS_ORIGINS`: the exact public HTTPS origin of the
     app, such as `https://your-service.up.railway.app`.
   - `MIGRATE_ON_STARTUP=false`.
   - For email, `EMAIL_USER` and `EMAIL_PASSWORD`.
   - For live M-Pesa payments, production Daraja credentials,
     `MPESA_ENV=production`, `MPESA_CALLBACK_URL` set to the public HTTPS
     origin, and a random `MPESA_CALLBACK_TOKEN` of at least 32 characters.
     The app adds its own callback path and token.

   Keep credentials in Railway variables, never in source control. `PORT` is
   provided by Railway; the container listens on that port.
5. Set the app service's pre-deploy command to `npm run migrate`. These
   incremental migrations run against the baseline schema before each release;
   keeping `MIGRATE_ON_STARTUP=false` prevents multiple app instances from
   racing to migrate at startup. Set the Railway health check path to
   `/api/health`, then deploy and verify `/`,
   `/FRONTEND/LOG-IN%20PAGE/log-in_page.html`, and `/api/health`.
6. Create the initial Super Admin from an authenticated app-service shell
   after deployment. Temporarily add `SUPER_ADMIN_NAME`, `SUPER_ADMIN_EMAIL`,
   and `SUPER_ADMIN_PASSWORD` as Railway variables, then run:

   ```sh
   npm run create-super-admin
   ```

   Use a unique password of at least 12 characters. Remove those three
   temporary variables immediately after account creation. This command uses
   the configured production database; there is no public Super Admin
   registration endpoint.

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
   computer's firewall for its private network, and confirm the router does
   not isolate Wi-Fi clients. Do not expose this port to the public internet.

For password-reset links sent by email to work on the local network, set
`FRONTEND_URL` in `backend/.env` to `http://<host-wifi-ip>:5000`. The IP should
be kept stable on the local network if you rely on emailed links.

## Pre-launch checks

- Confirm Railway has injected all required secrets and database settings.
- Confirm the MySQL baseline import completed before the first app deployment.
- Run `npm test --prefix backend` before building the release image.
- Verify the health check, email delivery, and (if enabled) M-Pesa callbacks
  before accepting real payments.
- Configure automated database backups before storing production data.
