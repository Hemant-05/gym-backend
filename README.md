# Gym Manager

Gym Manager is a multi-tenant gym subscription system with a Flutter Android app, Node.js/TypeScript API, and MySQL.

## Included workflows

- Owner and receptionist accounts. Owners configure staff, plans, packages, and prices; both roles can manage members and memberships.
- Gym-scoped records throughout the API, with the gym ID taken from the signed-in user rather than the request body.
- Member creation, search, archive/termination, subscription enrollment and renewal, payment recording, and subscription termination.
- Default duration plans: **1 month ₹600**, **3 months ₹1,500**, **6 months ₹2,500**, and **12 months ₹4,500**.
- Default service packages: Only Gym, Gym + Cardio, Gym + Cardio + MMA, Gym + MMA, Cardio + MMA, Gym + Zumba, and Zumba + Cardio. Owners can change package pricing and configure a separate package price for each duration through the API.
- Immutable plan/package/price snapshots on every subscription, so subsequent owner price edits do not alter historic memberships.
- Green active, orange ending-within-five-days, and red expired states in API responses and Android member data.
- Daily deduplicated FCM reminder worker (09:00 Asia/Kolkata) for owner/receptionist devices when Firebase credentials are configured.
- Polite, manual WhatsApp click-to-chat link. The app/API never automatically sends WhatsApp messages.

## Local API and MySQL

1. Copy [.env.example](.env.example) to `.env` and replace the password and `JWT_SECRET` with strong unique values.
2. Start the database and API:

   ```powershell
   docker compose up --build
   ```

   The API will run migrations before starting and listen on `http://localhost:3000` by default.

3. Create the first gym owner through `POST /v1/auth/register-owner`, then sign in with `POST /v1/auth/login`.

Without Docker, create a MySQL 8 database, set a `mysql://` `DATABASE_URL` in `api/.env`, then run:

```powershell
cd api
npm ci
npm run migrate
npm run dev
```

## Android client

From `mobile/`:

```powershell
flutter pub get
flutter run --dart-define=API_BASE_URL=https://api.example.com
```

For an Android emulator, the default API URL (`http://10.0.2.2:3000`) maps to the host computer. A physical device requires a reachable HTTPS API URL. The generated Android app ID is `com.gymmanager.app`; change it before publishing if it is not an available Play Console ID.

FCM requires a Firebase Android project and an environment-specific `android/app/google-services.json`, which is intentionally ignored by Git. Configure the matching server-side Firebase Admin environment variables in `.env` as described there.

## Security and operations

- No secrets are checked in. Passwords use bcrypt with cost 12; signed tokens require a 32+ character secret and expire after 12 hours by default.
- Helmet, CORS allowlisting, request-size limits, auth rate limiting, Zod input validation, parameterized SQL, and audit events are included.
- Terminate TLS at a reverse proxy/load balancer, set `CORS_ORIGIN` to the production web origin (if one exists), rotate secrets, encrypt database backups, and restrict PostgreSQL to the private network.
- Back up MySQL daily and test a restore before production. Monitor API health at `/health` and database/storage capacity.

## Verification performed

- `npm run build` completed successfully in `api/`.
- `npm test` completed successfully: 4 subscription/expiry/WhatsApp URL tests passed.
- Flutter source was formatted and static analysis completed with no errors or warnings. It currently reports 12 non-blocking style/deprecation infos.

Docker could not be executed in this workspace because Docker is not available on the command line, so the compose stack and Android release bundle have not been built or deployed here. For Hostinger shared hosting, follow [HOSTINGER_SHARED_MYSQL_DEPLOYMENT.md](docs/HOSTINGER_SHARED_MYSQL_DEPLOYMENT.md).
