# Deploy the API on Hostinger shared hosting

This API is now configured for **Hostinger MySQL**, not PostgreSQL. Do not use Docker Compose on shared hosting; Hostinger deploys and runs the Node.js application itself.

## Before deployment

1. In Hostinger, change the MySQL password because the initial password was exposed in a screenshot.
2. Keep the database user on **Full access**, so the API can create its own tables on first startup.
3. Push this project to a **private GitHub repository**. Never commit `.env`, passwords, `node_modules`, Firebase files, or Android signing files.

## Create the Node.js Web App

1. Open **Hostinger → Websites → Add website → Web App**.
2. Choose a subdomain such as `api.yourdomain.com`.
3. Connect GitHub and select the repository and deployment branch.
4. Use these settings:

   | Setting | Value |
   | --- | --- |
   | Framework | Express |
   | Node.js version | 20.x or 22.x |
   | Root directory | `api` |
   | Package manager | npm |
   | Build command | `npm ci && npm run build` |
   | Entry file, if requested | `dist/server.js` |
   | Start command, if requested instead | `npm start` |

The API runs its MySQL migrations automatically when it starts. Do not run migration SQL manually in phpMyAdmin unless a deployment log specifically tells you to.

## Environment variables

In the Web App’s **Environment variables** screen, add these values. Use the exact database/user names from your Hostinger dashboard, but do not put the password in GitHub.

```env
NODE_ENV=production
MYSQL_HOST=127.0.0.1
MYSQL_PORT=3306
MYSQL_DATABASE=YOUR_HOSTINGER_DATABASE_NAME
MYSQL_USER=YOUR_HOSTINGER_DATABASE_USER
MYSQL_PASSWORD=YOUR_NEW_DATABASE_PASSWORD
DATABASE_URL=mysql://YOUR_HOSTINGER_DATABASE_USER:YOUR_NEW_DATABASE_PASSWORD@127.0.0.1:3306/YOUR_HOSTINGER_DATABASE_NAME
JWT_SECRET=GENERATE_A_UNIQUE_RANDOM_SECRET_WITH_AT_LEAST_32_CHARACTERS
JWT_EXPIRES_IN=12h
CORS_ORIGIN=https://yourdomain.com
```

Hostinger Node.js applications connecting to a database in the same hosting account should use `127.0.0.1`; do not use `localhost` and do not enable **Allow IP**. The external database hostname and Allow IP option are only for connections from outside Hostinger.

If the password contains a character such as `@`, `:`, `/`, `?`, or `#`, URL-encode that character **only in `DATABASE_URL`**. Keep the original value in `MYSQL_PASSWORD`.

## Deploy and verify

1. Click **Deploy**. Review the build and runtime logs; the first startup should show `Applied migration 001_initial.sql`.
2. Open `https://api.yourdomain.com/health`.
3. A successful response is:

   ```json
   {"status":"ok"}
   ```

4. Register the first gym owner through the Android application or `POST /v1/auth/register-owner`.

After changing an environment variable, select **Restart** or **Redeploy** from Hostinger’s Node.js dashboard.

## Troubleshooting

- **`Access denied`**: check database/user/password spelling and use `127.0.0.1`.
- **`DATABASE_URL must start with mysql://`**: remove any previous `postgres://` value.
- **Migration fails because a table already exists**: do not delete tables blindly. Download the runtime log and inspect which migration statement failed.
- **App does not start**: confirm the Web App root is `api`, its entry file is `dist/server.js`, and the build command completed.
