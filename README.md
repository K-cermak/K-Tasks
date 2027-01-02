<p align="center">
  <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://cdn.karlosoft.com/cdn-data/ks/img/ktasks/logo-dark.svg">
      <source media="(prefers-color-scheme: light)" srcset="https://cdn.karlosoft.com/cdn-data/ks/img/ktasks/logo-light.svg">
      <img alt="K-Tasks" src="https://cdn.karlosoft.com/cdn-data/ks/img/ktasks/logo-light.svg" width="500">
  </picture>
  <p align="center">
    <a href="https://k-tasks.karlosoft.com/"><strong>Website</strong></a>
    &nbsp;·&nbsp;
    <a href="#quick-start"><strong>Quick start</strong></a>
    &nbsp;·&nbsp;
    <a href="https://github.com/K-cermak/K-Tasks/issues"><strong>Report a problem</strong></a>
  </p>
</p>

<br>

Self-hosted datasets and overview pages: small databases such as a to-do list, a shopping list, books, films, a wishlist, recipes or a project, shown as lists, tables, boards and galleries, and pages that lay them out in rows and columns of blocks. It installs on phones as a web app (PWA), works fully offline and syncs between devices within moments when online. One small server keeps everything in one directory, so a backup is a copy of that directory.

> **Note:** K-Tasks is heavily vibe-coded: most of its code was written with an AI assistant and only partly reviewed by a human. It is fine for everyday lists and tasks, but it is not recommended for critical systems or anywhere lost or wrong data could cause harm. Keep backups.

![The Overview page in the light theme](https://cdn.karlosoft.com/cdn-data/ks/img/ktasks/github-desktop-light.png)

| Dark theme | Books as a table | On a phone |
| --- | --- | --- |
| ![The Overview page in the dark theme](https://cdn.karlosoft.com/cdn-data/ks/img/ktasks/github-desktop-dark.png) | ![Books as a table grouped by status](https://cdn.karlosoft.com/cdn-data/ks/img/ktasks/github-books-light.png) | ![The Overview page on a phone](https://cdn.karlosoft.com/cdn-data/ks/img/ktasks/github-phone-light.png) |

## Features

- Datasets with the properties you choose: text, number, checkbox, date, select, multi-select, status, rating, link, e-mail, phone, and the created, edited and completed times. Items have notes, subtasks, images and files.
- Four layouts with filters, sorts, grouping and calculations: a list inspired by Google Tasks, a table, a board and a gallery.
- Pages of rows and columns of blocks: datasets, Today, Upcoming and Starred, headings, text, links, images, dividers, embedded web pages, clocks, countdowns, the weather (from [Open-Meteo](https://open-meteo.com/), asked by the server) and the next days of calendars given by their `.ics` addresses.
- Today, Upcoming and Starred across all datasets; reminders by Web Push and e-mail.
- Drag to reorder, select several items for bulk actions, archive, trash with Undo, and search across all datasets that ignores case and accents.
- Works offline: everything you can do with your data online also works without a connection, and changes sync when it comes back. Edits of the same item on two offline devices never overwrite each other silently: the losing version is kept as a conflict copy.
- Several accounts, each with private data: invite people by link, or open registration.
- Password login with optional two-step verification (TOTP), optional single sign-on through any OIDC provider.
- An optional captcha on sign-in, registration or both: Google reCAPTCHA v2, Cloudflare Turnstile, hCaptcha, or ALTCHA, which runs on your own server.
- Personal API tokens and a small REST API for scripts.
- Light and dark theme, 40 languages. The app follows the device's language until you pick one. The translations other than English were machine-made; corrections from native speakers are welcome.

Not included on purpose: sharing between users, relations and formulas, repeating items, calendar and timeline layouts, import and export.

## Quick start

You need Docker with Compose, a domain name pointing at the machine, and a reverse proxy that provides HTTPS (see [HTTPS and the reverse proxy](#https-and-the-reverse-proxy)). Browsers only allow the offline app and installing it over HTTPS.

1. Get the example Compose file and create the data directory. The container runs as user 1000, so that user has to own it:

   ```sh
   mkdir k-tasks && cd k-tasks
   curl -fsSLO https://raw.githubusercontent.com/K-cermak/K-Tasks/main/docker-compose.yml
   mkdir data && sudo chown 1000:1000 data
   ```

2. In `docker-compose.yml`, set `APP_BASE_URL` to the address people will use, such as `https://tasks.example.com`. It must match exactly: the server uses it for links and to refuse requests from other sites.
3. Start it:

   ```sh
   docker compose up -d
   docker compose logs -f   # optional: watch it start
   ```

4. Set up the reverse proxy below, open the address in a browser and create the first account, which becomes the administrator.

To add people, open **Administration** from the account menu and create an invite link. Until an administrator sets up a mail server under **Administration → E-mail**, the app sends no e-mail, so pass the link on yourself. With one, invite links, password reset links and reminders go by e-mail too.

Reminders arrive as notifications on every device where you turn them on under **Settings → This device**; on an iPhone or iPad only in the app added to the Home Screen.

On a phone, open the address and use **Add to Home Screen** (Safari: Share → Add to Home Screen; Chrome: the install prompt or the menu). On iPhones this also matters for your data: Safari may delete the data of a website that has not been opened for seven days, but not of an app on the home screen.

On an iPhone with a 120 Hz display, animations run at 60 frames per second, because Safari holds web pages and Home Screen apps to that by default. For smooth motion at 120 Hz, turn off **Prefer Page Rendering Updates near 60fps** under Settings → Apps → Safari → Advanced → Feature Flags. The setting applies to every website.

### Updating

```sh
docker compose pull && docker compose up -d
```

Database migrations run by themselves when the new version starts. Open apps show "Update available" and load the new version when you choose Reload.

## Configuration

All settings are environment variables. Only `APP_BASE_URL` is required. The server checks them at startup and stops with a message naming the variable if one is wrong.

| Variable | Default | Meaning |
| --- | --- | --- |
| `APP_BASE_URL` | (required) | Public address, such as `https://tasks.example.com`, with no path |
| `APP_DATA_DIR` | `/data` | Where the database, images, files and generated secret key live |
| `APP_SECRET_KEY` | generated | At least 32 characters. If unset, one is generated on first start and kept in `APP_DATA_DIR/secret.key`. Changing it signs out OIDC logins in progress and makes two-step verification secrets unreadable |
| `APP_PASSWORD_LOGIN_ENABLED` | `true` | `false` allows sign-in only through OIDC, which must then be configured |
| `APP_OIDC_DISCOVERY_URL` | | The provider's `.well-known/openid-configuration` URL |
| `APP_OIDC_CLIENT_ID` | | |
| `APP_OIDC_CLIENT_SECRET` | | OIDC is on when all three OIDC variables are set |
| `APP_OIDC_PROVIDER_NAME` | `SSO` | Label of the sign-in button |
| `APP_OIDC_AUTO_PROVISION` | `false` | Create accounts for people the provider knows but the app does not |
| `APP_VAPID_PUBLIC_KEY`, `APP_VAPID_PRIVATE_KEY` | generated | The key pair for push notifications. If unset, one is generated on first start and kept in the database; set both or neither |
| `APP_VAPID_CONTACT` | the sender address, or `APP_BASE_URL` | A `mailto:` or `https:` address push services can reach you at |
| `APP_ALLOW_PRIVATE_SUBSCRIPTION_URLS` | `false` | Allow calendar blocks to show calendars on private networks, such as another server at home |
| `APP_TRUSTED_PROXIES` | | Comma-separated addresses or networks of reverse proxies whose `X-Forwarded-For` is believed, for the client address in logs and sign-in throttling |
| `APP_LOG_LEVEL` | `info` | `debug`, `info`, `warning`, `error` or `critical` |

Open registration, the captcha, the mail server, storage limits per user, how long items stay in the trash (7 days at first), the largest image (10 MB) and other file (25 MB), the file types that may be attached, whether web pages may be embedded in pages, whether weather and calendar blocks are on, and how long a sign-in lasts without use (180 days) are set by an administrator in the app, not here.

### Single sign-on (OIDC)

Register the app with your provider (Authentik, Keycloak, Authelia, Google, …) as a confidential client using the authorization code flow, with the redirect URI `https://tasks.example.com/api/v1/auth/oidc/callback` (your `APP_BASE_URL` followed by `/api/v1/auth/oidc/callback`) and the scopes `openid email profile`. Then set the three OIDC variables.

Someone signing in through the provider is matched to an account in this order: an account already linked to them; an account with the same e-mail address, if the provider says the address is verified; a new account, if `APP_OIDC_AUTO_PROVISION` is on. Otherwise they are told to ask an administrator. Signed-in users can link and unlink the provider in their security settings.

### Captcha

An administrator can ask for a captcha under Administration → Captcha, on sign-in, on registration (open registration and invite links) or on both. Single sign-on, two-step verification codes and password reset links never ask for one.

| Provider | Keys | Privacy |
| --- | --- | --- |
| ALTCHA | none | The browser solves a short calculation (about a second) that this server issues and checks. Nothing goes to a third party, and it works without internet access. |
| Cloudflare Turnstile | site key and secret key from the Cloudflare dashboard | Cloudflare sees the address and browser of everyone who opens the form. |
| Google reCAPTCHA v2 | a v2 "I'm not a robot" checkbox key pair from the reCAPTCHA admin console | Google sees the address and browser of everyone who opens the form. |
| hCaptcha | site key and secret key from the hCaptcha dashboard | hCaptcha sees the address and browser of everyone who opens the form. |

Register your domain with the provider. New keys take effect only after you solve the captcha once on the administration page, so a mistyped key cannot lock anyone out. If keys stop working later, for example because they were deleted at the provider, turn the captcha off from the command line with `disable-captcha` (see below). With a hosted provider, the server must be able to reach its verification endpoint; if it cannot, sign-in is refused rather than let through.

The widget runs in a small page of its own, `/captcha.html`, embedded in the form. Only that page's Content-Security-Policy allows the provider's scripts; the rest of the app keeps its strict policy.

## HTTPS and the reverse proxy

The container speaks plain HTTP on port 8000. Put a reverse proxy in front of it that handles HTTPS. Two things matter for the proxy:

- The live updates use Server-Sent Events on `/api/v1/sync/events`, a response that stays open. The proxy must not buffer it and must not close it early.
- Request bodies up to the file limit (25 MB by default, images 10 MB) must get through, and a sync request can carry up to about 1 MB of changes.

Run exactly one container. Live updates are passed around inside the server process and SQLite has a single writer, so several copies behind a load balancer would not see each other's changes.

### Caddy

Caddy gets a certificate by itself and passes event streams through unbuffered:

```caddy
tasks.example.com {
	reverse_proxy 127.0.0.1:8000
}
```

### nginx

```nginx
server {
    listen 443 ssl;
    http2 on;
    server_name tasks.example.com;

    ssl_certificate     /etc/letsencrypt/live/tasks.example.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/tasks.example.com/privkey.pem;

    # Above the largest file set in the administration; raise it if you allow larger files.
    client_max_body_size 30m;

    location / {
        proxy_pass http://127.0.0.1:8000;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }

    # The live update stream: unbuffered and long-lived.
    location /api/v1/sync/events {
        proxy_pass http://127.0.0.1:8000;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_http_version 1.1;
        proxy_set_header Connection "";
        proxy_buffering off;
        proxy_read_timeout 1h;
    }
}
```

If the proxy runs in Docker too, point it at the container by its service name instead of `127.0.0.1`, and remove the `ports` section from the Compose file.

## Backup and restore

Everything lives in the data directory: the SQLite database, the images and files, and the generated secret key.

```sh
docker compose stop
cp -a data "backup-$(date +%F)"
docker compose start
```

Stop the container first, so the database is not copied halfway through a write. To restore, stop the container, replace `data` with the backup and start it again. What changed after the backup was taken is gone, on the devices too: they notice that the server is behind them and load its state again.

## Administration from the command line

For a locked-out administrator, or when no one else can help. The commands run inside the container, where the `APP_*` variables are already set, and change the database directly; the running app picks the change up at once.

```sh
docker compose exec k-tasks python -m app.cli <command> [e-mail]
```

With plain Docker, use `docker exec <container> python -m app.cli …` instead.

| Command | What it does |
| --- | --- |
| `reset-password <e-mail>` | Prints a password reset link, valid for 24 hours and usable once, for you to pass on. An older reset link for the same account stops working. A deactivated account cannot use it until it is reactivated. |
| `disable-totp <e-mail>` | Turns off two-step verification and deletes the recovery codes, for someone who lost both their phone and their codes. They can set it up again in their security settings. |
| `make-admin <e-mail>` | Grants admin rights. A deactivated account stays deactivated; reactivate it in the administration. |
| `disable-captcha` | Turns off the captcha on sign-in and registration, for example when its keys were deleted at the provider and nobody can sign in. |

The e-mail address is matched without regard to case. `python -m app.cli --help` lists the commands. The exit code is 0 on success, 1 when the command fails (no account with that address, for example) and 2 for a configuration problem or a mistyped command.

In a development setup, run the same commands from `backend` with `uv run`, pointing them at the development data:

```sh
cd backend
APP_BASE_URL=http://localhost:5173 APP_DATA_DIR=.data uv run python -m app.cli make-admin someone@example.com
```

## REST API

Create a token under Settings → API tokens, choosing read or read and write access. The token works only for datasets and items, never for account, security or admin settings. Values are given by property name and options by name.

```sh
curl -H "Authorization: Bearer $TOKEN" https://tasks.example.com/api/v1/datasets
curl -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
     -d '{"title": "Dune", "values": {"Author": "Frank Herbert", "Rating": 5}}' \
     https://tasks.example.com/api/v1/datasets/<dataset id>/items
```

The full reference is at `/api/v1/docs` on your instance.

## Adding a translation

1. Copy `frontend/src/locales/en.json` to `frontend/src/locales/<code>.json`, for example `eu.json`, and translate the values. Keep the keys and the `{placeholders}`, and write `@` as `{'@'}`.
2. Add the language to `locales` in `frontend/src/locales/index.ts`, under the same code, with its English and native names and the plural categories it uses for whole numbers ([CLDR plural rules](https://www.unicode.org/cldr/charts/latest/supplemental/language_plural_rules.html)). A message with a plural (` | ` in English) then has one form per category, in that order.
3. `just check` runs a test that every language has the same keys, placeholders and number of plural forms as English.

People can then pick it under Settings → Profile.

## Development

You need Python 3.15 with [uv](https://docs.astral.sh/uv/), Node 26 with pnpm 12, [just](https://just.systems/) and Docker.

```sh
just setup                                       # install dependencies of both sides
cd frontend && pnpm exec playwright install chromium && cd ..   # once, for end-to-end tests
just dev                                         # backend on :8000 and Vite on http://localhost:5173
```

Open http://localhost:5173 exactly: `127.0.0.1` is a different address to the browser, and the server refuses changes from it. `just dev` keeps its data in `backend/.data`. Other recipes:

| Command | |
| --- | --- |
| `just check` | Lint, type checks and unit tests of both sides, as CI runs them |
| `just fmt` | Format both sides |
| `just test-e2e` | Build the image and run the Playwright tests against it |
| `just api-types` | Regenerate the frontend's API types after changing the API |
| `just docker` | Build the image |
| `just screenshots` | Render the screenshots in this README from the built image |

How it is built and why is described in [docs/SPEC.md](docs/SPEC.md). See [CONTRIBUTING.md](CONTRIBUTING.md) before sending changes.

## Third-party software

K-Tasks is built on open-source libraries and the Geist typeface. Their licenses and copyright notices are listed in the app under Settings → About → Third-party notices, and at `/third-party-notices.txt` on every instance. The list is generated when the image is built.

## Security

Please report vulnerabilities privately, not in public issues. How to do it is described in [SECURITY.md](SECURITY.md).

## License

MIT, see [LICENSE.md](LICENSE.md).

<br>

<sub>K-Tasks is an independent project inspired by Google Tasks and Notion. It is not affiliated with, endorsed by or sponsored by Google or Notion Labs. Google Tasks is a trademark of Google LLC; Notion is a trademark of Notion Labs, Inc.</sub>
