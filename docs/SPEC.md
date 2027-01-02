# K-Tasks specification

## 1. Product

K-Tasks is a self-hosted app for the longer-running things in life and for overviews of them. It is the third app of a family: K-Notes holds quick notes, K-Calendar holds events in time, and K-Tasks sits between them. A user keeps **datasets**, small databases such as a to-do list, a shopping list, books read, films to see, a wishlist, recipes or a project, each with the properties the user chooses. The user then lays out **pages** of blocks that show those datasets as lists, tables, boards or galleries, filtered and sorted for that page, beside headings, text, links, images and embedded web pages. One person or a small group (family, friends) runs one instance. Each user's data is private; there is no sharing between users.

The app is a web app. On phones it is used as a PWA added to the home screen, with no app store involved. It must work fully offline: everything a user can do with their data online, they can do without a connection, and the changes synchronise when the connection returns. The exceptions are things that need the server by nature: account, security and admin settings, downloading a file that is not yet on the device, subscribing a device to push notifications, and showing an embedded web page.

K-Tasks is built from a copy of K-Notes 0.4.1 and keeps its architecture, sync protocol, accounts and look. Reminders (Web Push and e-mail), the mail server setting, the time zone in the profile and the newer shared interface components come from K-Calendar 0.4.1. Where this specification says "as in K-Notes" or "as in K-Calendar", that project's behaviour and code are the reference; both repositories sit next to this one (`../K-Notes`, `../K-Calendar`). (Decided by the owner on 2026-12-08, together with everything else in this first version of the specification.)

### In scope

- Datasets: flat databases (no nesting), created empty or from a template, with user-defined properties of the types in section 4.3. Every item has a title and a star; one property can mark items as done and one date property can be their due date (section 4.4).
- Items with notes (rich text with lists), one level of subtasks, images and files.
- Four layouts for showing a dataset: list (inspired by Google Tasks), table, board and gallery, each with filters, sorts, grouping, visible properties and calculations.
- Pages: rows of up to four columns, each column a stack of blocks, rearranged by dragging. Block kinds: dataset, heading, text, link, image, divider, web page.
- A dataset library: every dataset can also be opened on a screen of its own.
- Three fixed screens across all datasets: Today, Upcoming and Starred.
- Reminders for items with a due date, by Web Push and by e-mail.
- Search, archive, trash, multi-select with bulk actions, undo.
- Light and dark theme; the interface in every language K-Notes ships (40).
- Accounts as in K-Notes: first-run setup creates the admin; invites by link, optional open registration; password with optional TOTP, optional OIDC single sign-on; optional captcha; personal API tokens and a small REST API; storage quotas.
- Offline-first sync across devices, near-instant when online.

### Out of scope

Do not build these, and do not add hooks or abstractions in anticipation of them:

- Sharing datasets, items or pages between users; public links; collaborators.
- Relations between datasets, rollups, formulas.
- Repeating items. Quick add that reads dates, datasets or tags out of typed text.
- Calendar and timeline (Gantt) layouts. Habit tracking.
- Automation rules, webhooks.
- Import and export of any kind (CSV, iCalendar, Google Tasks, Notion, backups); backup is copying the data directory. The calendar block (section 7.13) only shows the events of an iCalendar address and keeps none.
- Nested datasets, nested pages. Views across datasets other than Today, Upcoming and Starred. Blocks other than the twelve in section 7.
- Charts, number or summary blocks, embeds other than the web block.
- Version history of items, time tracking.
- Any AI or LLM feature.
- PostgreSQL or any second database. Native apps, browser extensions. End-to-end encryption.

### Look and feel

The same visual design as K-Notes and K-Calendar (section 12, Visual design). The behaviour is inspired by familiar apps: the list layout and the item checkbox by Google Tasks; datasets, properties, view settings, tables, boards and galleries by Notion's databases; pages by Notion's columns. The shell, the gallery, sheets and gestures follow K-Notes. Do not use Google's or Notion's names, logos or typefaces.

The name lives only in `branding.json` at the repository root (app name, short name, description, theme colour, and the background colour of the launch screen); the backend, the frontend and the web manifest read it from there. The icon is the mark from the owner's logo, kept in `frontend/public/icon.svg` as the favicon, the source of the PWA icons and the e-mail logo, and the logo in the top bar and drawer; the app shows it next to the name rather than using the wordmark. As a picture the icon is exempt from the colour rules of section 12. The source artwork and the wordmark versions are kept outside the repository and published on a CDN for the README and the website.

## 2. Architecture

```
Browser (Vue PWA)
  UI  <->  Dexie (IndexedDB): datasets, properties, options, items, attachments,
                pages, rows, columns, blocks, blobs, outbox, meta
                |
           sync engine  -- push ops / pull changes / SSE wake-up / blob transfer
                |
FastAPI  (/api/v1/*, and the built SPA on every other path)
  auth, sync, blobs, admin, tokens, push, REST API for tokens
  services/merge  (single write path)          background loop (asyncio task):
                |                                reminders, trash purge, nightly cleanup
        SQLite (WAL)  +  blob files          both under /data
                                                  |              |
                                             SMTP server    Push services
                                             (optional)
```

Decisions and their reasons:

- **Local database is the UI's source of truth**, as in K-Notes. Components read from Dexie through live queries and write through repository functions. The network is only touched by the sync engine. This is what makes offline work and keeps the UI instant.
- **The server is the durable source of truth.** A browser may evict local data (iOS does this under storage pressure). Local data must always be rebuildable from the server; the only thing at risk is the outbox, so it is flushed as early as possible and its size is shown to the user.
- **Views are evaluated in the browser.** Filters, sorts, grouping and calculations (section 6) run over the local data in pure functions in `frontend/src/query/`. The server never evaluates a view; it only stores view settings. This keeps every view working offline.
- **Derived changes are computed on both sides with the same rules.** Some ops change other rows too (section 5.5: converting a property's type, deleting a property or option, moving an item to another dataset). The server applies these in the same transaction; the client applies the same rules locally so the UI is right offline. Shared test vectors in `shared/fixtures/` keep the Python and TypeScript implementations identical.
- **SQLite only, one process.** One container, one volume, backup by copying a directory. SSE fan-out is an in-process registry, SQLite has a single writer, and the background loop must run once. Run uvicorn with exactly one worker. Do not add Redis or a broker.
- **Sync SQLAlchemy sessions with plain `def` endpoints.** FastAPI runs them in its thread pool. Only the SSE endpoint is `async def`. Sync endpoints wake SSE listeners with `loop.call_soon_threadsafe`.
- **SSE rather than WebSocket.** The server only needs to tell clients "something changed, pull".
- **Field-level merge with conflict copies rather than a CRDT**, as in K-Notes. Data is personal, so real conflicts are rare.
- **Cookie sessions rather than JWT in localStorage.**

### SQLite settings

Set on every connection: `journal_mode=WAL`, `foreign_keys=ON`, `busy_timeout=5000`, `synchronous=NORMAL`. Alembic migrations run automatically at startup before the app accepts requests.

### API conventions

Base path `/api/v1`, JSON. Errors have one consistent shape with a machine-readable code and a message. A resource that belongs to another user returns 404, not 403, so its existence is not revealed. The frontend never hand-writes API types: FastAPI publishes an OpenAPI schema, `openapi-typescript` turns it into types and `openapi-fetch` gives a typed client. CI fails if the generated file is out of date.

| Area | Endpoints |
| --- | --- |
| Public | `GET /config`, `GET /health` |
| Auth | `POST /auth/setup`, `/auth/login`, `/auth/login/totp`, `/auth/logout`, `/auth/register`, `/auth/invite/*`, `/auth/password-reset/*`, `GET /auth/oidc/login`, `GET /auth/oidc/callback`, `GET /auth/captcha/challenge` |
| Account | `GET`, `PATCH` and `DELETE /me`, `/me/password`, `/me/totp/*`, `/me/sessions`, `/me/tokens`, `/me/oidc`, `/me/storage`, `/me/push-subscriptions` |
| Sync | `POST /sync/push`, `GET /sync/pull`, `GET /sync/events` (section 5) |
| Blobs | `HEAD`, `PUT` and `GET /blobs/{hash}` (section 9) |
| REST API for tokens | `/datasets`, `/datasets/{id}/items`, `/items/{id}` (section 13) |
| Weather | `GET /weather`, `GET /weather/places` (section 7.11) |
| Calendar | `POST /calendar/events` (section 7.13) |
| Admin | `/admin/users`, `/admin/invites`, `/admin/settings`, `/admin/captcha`, `/admin/status`, `/admin/test-email` |

## 3. Configuration

All settings are environment variables with the neutral prefix `APP_`, so a rename of the project does not break deployments. The app must start and be usable with nothing set except `APP_BASE_URL`. Validate configuration at startup and fail with a message that names the variable and the problem.

| Variable | Default | Meaning |
| --- | --- | --- |
| `APP_BASE_URL` | none | Public URL, such as `https://tasks.example.com`. Required. Used for links in e-mails, invite and reset links, the OIDC redirect, cookie security and the origin check |
| `APP_DATA_DIR` | `/data` | SQLite file, blobs, generated secrets |
| `APP_SECRET_KEY` | generated | If unset, generated on first start and kept in `APP_DATA_DIR/secret.key` |
| `APP_PASSWORD_LOGIN_ENABLED` | `true` | `false` allows only OIDC; refused at startup unless OIDC is configured |
| `APP_OIDC_DISCOVERY_URL`, `APP_OIDC_CLIENT_ID`, `APP_OIDC_CLIENT_SECRET` | none | OIDC is enabled when all three are set |
| `APP_OIDC_PROVIDER_NAME` | `SSO` | Label of the sign-in button |
| `APP_OIDC_AUTO_PROVISION` | `false` | Create accounts for people the provider knows but the app does not |
| `APP_VAPID_PUBLIC_KEY`, `APP_VAPID_PRIVATE_KEY` | generated | Web Push keys, kept in `settings` when generated |
| `APP_VAPID_CONTACT` | derived from the sender address or `APP_BASE_URL` | Contact sent to push services |
| `APP_ALLOW_PRIVATE_SUBSCRIPTION_URLS` | `false` | Calendar blocks may fetch addresses on internal networks (section 7.13) |
| `APP_TRUSTED_PROXIES` | none | Proxies whose `X-Forwarded-*` headers are believed |
| `APP_LOG_LEVEL` | `info` | |

Instance settings that an admin changes in the administration, stored in the `settings` table (a missing key means the default):

| Setting | Default | Range | Meaning |
| --- | --- | --- | --- |
| Delete from the trash after | `7` days | 0 to 3650 | Days before trashed items, datasets and pages are purged. `0` disables purging. Shortening it asks for confirmation |
| Maximum image size | `10` MB | 1 to 100 | Largest image upload. The reverse proxy's body size limit must allow it |
| Maximum file size | `25` MB | 1 to 500 | Largest upload of another file type |
| Allowed file types | see section 9 | list of extensions | Files other than images that may be attached |
| Web blocks | on | on or off | Off hides the web block and shows existing ones as links (section 7.7) |
| Weather blocks | on | on or off | Off hides the weather block, stops the server from asking the weather service, and leaves existing ones showing only their place (section 7.11) |
| Calendar blocks | on | on or off | Off hides the calendar block, stops the server from fetching calendars, and leaves existing ones showing only their header (section 7.13) |
| Sign people out after inactivity | `180` days | 1 to 3650 | Sliding session lifetime |
| Registration, captcha, mail server, default storage quota | as in K-Notes and K-Calendar | | |

`GET /api/v1/config` is public and returns what the client needs before login: app name, version, whether first-run setup is still needed, whether registration is open, which login methods are enabled and the OIDC label, the trash period, the image and file limits and the allowed file types, whether web, weather and calendar blocks are on, whether e-mail is configured, the VAPID public key, and the captcha (provider, site key, where it applies) or `null`.

## 4. Data model

IDs are UUIDs generated by the client with `crypto.randomUUID()`, so entities can be created offline. Timestamps are integers in milliseconds since the Unix epoch, UTC. Dates the user enters (due dates, date properties) are floating wall-clock strings (section 4.3).

### 4.1 Synced entities

Every synced row has the bookkeeping columns of K-Notes: `user_id` (owner; every query filters by it; rows are keyed by (`user_id`, `id`)), `seq` (the user's change counter when the row last changed), `field_meta` (JSON map from field name to `{seq, at, dev}`) and `deleted` (tombstone; a tombstoned row keeps its ID and bookkeeping, its content is cleared, and it is kept permanently).

**datasets**

| Field | Type | Notes |
| --- | --- | --- |
| `id` | uuid | |
| `kind` | `dataset` or `template` | Immutable. A template is a user's saved template (section 8.2): properties, options, roles and view, never items (an item for one is `rejected` with `invalid_parent`), never shown in the library |
| `name` | string | At most 200 characters |
| `icon` | string | Key of a Lucide icon; an unknown key shows the fallback |
| `color` | string | Palette key (section 12) |
| `title_name` | string | The label of the title column, at most 100 characters; empty means the localised "Name" |
| `done_property_id` | uuid or null | The property with the done role (section 4.4) |
| `due_property_id` | uuid or null | The property with the due role |
| `default_reminders` | JSON list | Reminders given to a new item when it gets a due date (section 10) |
| `show_count` | bool | Whether the drawer shows the count of items not done beside the dataset; default true, for a new dataset what the profile's `new_dataset_count` says |
| view fields | | The settings of the dataset's own screen (section 6.1) |
| `position` | string | Order in the library |
| `archived` | bool | |
| `trashed_at` | int or null | |
| `created_at`, `updated_at` | int | |

**properties**: `id`, `dataset_id` (immutable), `name` (at most 100 characters, unique per dataset compared case-insensitively; a push that creates a duplicate name gets ` (2)`, ` (3)`… as labels do in K-Notes), `type` (section 4.3), `config` (JSON, per type), `position` (order of columns and fields).

**options** (of select, multi-select and status properties): `id`, `property_id` (immutable), `name` (at most 100 characters, unique per property case-insensitively, deduplicated like property names), `color` (palette key), `group` (`todo`, `progress` or `done` for status options, null otherwise), `position`.

**items**

| Field | Type | Notes |
| --- | --- | --- |
| `id` | uuid | |
| `dataset_id` | uuid | Mutable: moving an item to another dataset (section 5.5) |
| `parent_id` | uuid or null | Set on subtasks: the parent is a live top-level item of the same dataset. One level only: an item with subtasks cannot get a parent. Otherwise `rejected` with `invalid_parent` |
| `title` | string | Plain text, at most 1000 characters |
| `body` | JSON | Rich text, section 4.5. At most 100 000 characters serialised |
| `starred` | bool | |
| `values` | JSON map | Property id to value, section 4.3. Each value is its own field for merging, named `value:<property id>` |
| `completed_at` | int or null | When the item became done; written by the client together with the change that makes it done or not done |
| `reminders` | JSON list | Section 10 |
| `position` | string | Among the top-level items of the dataset, or among the subtasks of the parent |
| `trashed_at` | int or null | |
| `conflict_of` | uuid or null | Set on conflict copies |
| `created_at`, `updated_at` | int | `updated_at` moves on every change except `position`, `trashed_at` and `conflict_of` |

**attachments**: `id`, `item_id` (immutable), `blob_hash` (immutable), `kind` (`image` or `file`), `mime`, `name` (file name, at most 255 characters), `size`, `width` and `height` (images), `position`.

**pages**: `id`, `name` (at most 200 characters), `icon`, `color` (from the palette, as datasets), `position`, `archived`, `trashed_at`, `created_at`. Which page is the home page is a profile setting (`home_page_id`), so two devices cannot make two pages the home page.

**rows**: `id`, `page_id` (immutable), `position`.

**columns**: `id`, `row_id` (immutable), `width` (integer 2 to 12), `position`. Widths are read as ratios: the editing tools keep the columns of a row summing to 12, but a row whose widths sum to something else after concurrent edits is drawn in proportion.

**blocks**

| Field | Type | Notes |
| --- | --- | --- |
| `id` | uuid | |
| `page_id` | uuid | Immutable |
| `column_id` | uuid | Mutable: moving a block |
| `position` | string | Order within the column |
| `kind` | string | Immutable: `dataset`, `screen`, `heading`, `text`, `link`, `image`, `divider`, `web`, `clock`, `weather`, `countdown`, `calendar` |
| `height` | int or null | Pixels; null is the default for the kind (section 7) |
| `dataset_id` | uuid | Dataset blocks; immutable |
| view fields | | Dataset blocks: section 6.1 |
| `text` | string | Heading blocks and the label of a divider, at most 200 characters |
| `icon`, `color` | string | Heading blocks: an optional icon (empty for none) in a palette colour. Countdown blocks: the icon of the header |
| `style` | string | Divider blocks: `line` (a hairline) or `space` (empty space) |
| `screen` | string | Screen blocks: `today`, `upcoming` or `starred` |
| `body` | JSON | Text blocks: rich text as in item notes (section 4.5), at most 100 000 characters of JSON |
| `title` | string | Link, web and countdown blocks, at most 200 characters; empty means the target's name, the address or "Countdown" |
| `target` | JSON | Link blocks: `{"page": id}`, `{"dataset": id}` or `{"url": "https://…"}` |
| `url` | string | Web blocks, `https://` only, at most 2048 characters |
| `blob_hash`, `mime`, `image_width`, `image_height` | | Image blocks: the picture, stored like an attachment (section 9) |
| `caption` | string | Image blocks, at most 500 characters |
| `face` | string | Clock blocks: `digital` or `analog` |
| `seconds` | bool | Clock blocks: whether the seconds show |
| `zone` | string | Clock blocks: an IANA time zone; empty means the profile's |
| `show_zone` | bool | Clock blocks: whether the zone line shows under the time |
| `place` | JSON or null | Weather blocks: `{"name": "…", "lat": …, "lon": …}`, the name at most 200 characters |
| `forecast` | bool | Weather blocks: the next five days under the current weather |
| `unit` | string | Weather blocks: `c` or `f` |
| `colored` | bool | Weather blocks: icons in palette colours rather than in `ink` |
| `show_header` | bool | Dataset, screen, clock, weather, web, countdown and calendar blocks: whether the header shows while viewing; default true, for a new block what the profile's `new_block_header` says |
| `date` | string | Countdown blocks: `YYYY-MM-DD` or `YYYY-MM-DDTHH:MM`, floating; empty before one is chosen |
| `precision` | string | Countdown blocks: `days`, `minutes` or `seconds` |
| `yearly` | bool | Countdown blocks: whether the date comes back every year |
| `show_date` | bool | Countdown blocks: whether the date shows under the count; default true |
| `background` | string | Text blocks: a palette key, or empty for none |
| `always_edit` | bool | Text blocks: whether the text is edited while viewing too; default false |
| `calendars` | JSON | Calendar blocks: at most 5 of `{"name": "…", "url": "https://…", "color": "…"}`, the name at most 100 characters and possibly empty, the address `http` or `https` and at most 2048 characters, the colour from the palette |
| `days` | int | Calendar blocks: how many days show, 1, 7, 14 or 30; default 7 |
| `show_location` | bool | Calendar blocks: whether the location shows in the list; default true |
| `show_tags` | bool | Calendar blocks: whether the tags show in the list; default true |
| `only_tags` | JSON | Calendar blocks: at most 20 names of tags, each at most 100 characters; only events with any of them show. Empty shows all |

### 4.2 Non-synced server tables

As in K-Notes: `users`, `sessions`, `api_tokens`, `invites` (with `purpose`), `recovery_codes`, `blobs` (now with `kind`), `applied_ops`, `settings`. Users gain the profile fields of K-Calendar that K-Tasks needs: `timezone` (IANA name), `week_start` (monday or sunday), `device_locale`, `email_reminders_enabled`, plus `home_page_id` and `start_screen` (`last`, `home`, `today`, `upcoming` or `starred`; default `last`) and `hidden_screens` (a list of `today`, `upcoming` and `starred`, empty by default), and `new_dataset_count` and `new_block_header` (what the app gives to `show_count` and `show_header` when it creates a dataset or a block; default true, and changing them leaves existing ones alone); `default_view` of K-Notes goes. From K-Calendar: `push_subscriptions`, `notification_log`, and a reminder schedule table (section 10).

As in K-Calendar, first-run setup, registration and accepting an invite send the device's time zone and interface language, which become `timezone` (UTC when missing or unknown) and `device_locale`; a profile update may send `device_locale` again. An account made by OIDC auto-provisioning starts with UTC and no `device_locale`. `home_page_id` is null or a live page of the user; purging that page clears it.

### 4.3 Property types and values

| Type | Value | `config` | Notes |
| --- | --- | --- | --- |
| `text` | string, at most 10 000 characters | | Plain; URLs in it are clickable at render time |
| `number` | finite number | `format` (`number`, `percent`, `currency`), `decimals` (0 to 6, or null for as entered), `currency` (ISO 4217), `unit` (at most 10 characters), `grouping` (bool, default true; off for years), `display` (`number`, `bar`, `ring`), `max` (greater than 0, at most 10^15, default 100), `show_number` (bool, default true), `color` (a palette key, default `graphite`, or a scale: `green_red`, `red_green`) | A percent of 50 is stored as 50 |
| `checkbox` | bool | | A missing value is false |
| `date` | `{"start": d, "end": d}` where `d` is `YYYY-MM-DD` or `YYYY-MM-DDTHH:MM`; `end` optional | `range` (bool: whether an end may be set) | Floating: no zone. Time is optional per value |
| `select` | option id | | |
| `multi` | list of option ids, at most 100 | | Merged as a set (section 5.2) |
| `status` | option id | | Options belong to the groups `todo`, `progress`, `done` |
| `rating` | integer 1 to 5 | | |
| `url` | string, `http` or `https`, at most 2048 characters | | |
| `email` | string, at most 320 characters | | |
| `phone` | string, at most 64 characters | | |
| `created`, `edited`, `completed` | none | | Read-only, from `created_at`, `updated_at`, `completed_at` |

A new status property gets the options "Not started", "In progress" and "Done", one in each group. A status property may have several options in a group. A new item, made in the interface or through the REST API, gets the first option of the `todo` group of each status property of its dataset unless it is made with a value for it.

A valid value also meets these rules; anything else is not a value of the type (coercion, section 5.2):

- `date`: `end` only when the property's `range` is on, in the same form as `start` (both dates or both date-times) and not before it.
- `url`: `http://` or `https://` followed by a host.
- `email`: one `@` with text on both sides and no spaces.
- `phone`: at least one digit, and only digits, spaces and `+ - ( ) . /`.
- `number`: integers are stored without a fraction (`5`, not `5.0`).
- A property's `config` holds only the keys of its type; a type change resets it to the defaults of the new type unless the same op sets it.

A number shows as a number, or as a bar or a ring filled up to `max`, with the number beside it unless `show_number` is off; a value outside 0 to `max` fills none or all of it. A palette colour paints the bar or the ring, or the number when it stands alone (`graphite` leaves it in the colour of the text). A scale picks the colour by the value, in five equal steps up to `max`: `green`, `lime`, `amber`, `orange`, `red`, or the other way round, so a difficulty of 1 to 5 with the maximum 5 has one colour per step. Editing always works with the number. (Decided by the owner on 2027-01-02.)

### 4.4 Roles

- **Done.** At most one property per dataset, a checkbox or a status. An item is done when its checkbox is checked, or when its status option is in the `done` group. Datasets without a done property have no checkbox in front of items and no Done section. Checking an item with a status sets the first option of the `done` group; unchecking sets the first of the `todo` group.
- **Due.** At most one date property per dataset. Today, Upcoming and reminders use it; datasets without it do not appear there. A range is due from its start and overdue only once its end has passed; while it is under way it counts as due today. Reminders count from its start.

A role pointing at a deleted property is treated as unset and cleared (section 5.5). A role set to a property of another dataset or of a type that cannot hold it is `rejected` with `invalid_role`; a type change that makes the property unable to hold its role clears the role.

### 4.5 Rich text

`body` (an item's notes, a text block's text) is a Tiptap (ProseMirror) JSON document restricted to the K-Notes schema (`doc`, `paragraph`, `heading` level 1 or 2, `text`, `hardBreak`, marks `bold`, `italic`, `underline`) plus the marks `strike`, `textColor` and `highlight` (each with `color`, a palette key) and `link` (with `href`, an `http` or `https` address of at most 2048 characters), and the nodes `bulletList`, `orderedList` (with `start`), `listItem`, `taskList` and `taskItem` (with `checked`). An item of any list is a paragraph followed by at most one nested list of any kind; lists nest at most three levels. Typing `- `, `* `, `1. ` or `[ ] ` at the start of a paragraph starts a list; Tab and Shift+Tab nest and un-nest; Enter on an empty item leaves the list. Backspace at the start of a paragraph below a list joins it to the last item, an empty one just goes, and two lists of one kind that meet this way become one. A link has its own text and is made from the format menu, which adds a missing `https://`; an address written in the text (`http://`, `https://` or `www.`) shows as a link without being stored as one. A link opens with a click while reading and with Ctrl or Cmd and a click while writing, where the link at the caret is also offered under the text. (Colours, strikethrough, links and checklists decided by the owner on 2027-01-02.) The server validates the document with Pydantic and rejects anything else; the client renders only through Tiptap or a small JSON walker. Never store or render HTML strings. Both sides can turn a document into plain text (search, the REST API).

### 4.6 Ordering

Datasets, pages, properties, options, top-level items, subtasks, attachments, rows, columns and blocks are ordered by `position`, a fractional index string (`fractional-indexing`), then by `id`. Moving an entity writes one field on one row.

### 4.7 Limits

| What | Limit |
| --- | --- |
| Datasets per user (templates included) | 500 |
| Properties per dataset | 100 |
| Options per property | 500 |
| Items per dataset | 20 000 (designed for 10 000 and 50 000 per user; section 14) |
| Attachments per item | 100 |
| Pages per user | 200 |
| Columns per row | 4 in the interface; the server accepts up to 12, so a column made on two devices at once is never refused (more than four are drawn, never created) |
| Blocks per page | 300 |

Exceeding a limit in a push is `rejected` with `too_large`; the interface disables the action before that.

### 4.8 JSON fields

The server checks the shape and the size of these fields and rejects anything else with `invalid_field`; it does not check that the IDs in them exist (a view naming a deleted property ignores it, section 5.5).

- **View fields** (datasets and dataset blocks; each is its own field for merging):
  - `layout`: `list`, `table`, `board` or `gallery`.
  - `filter`: `{"op": "and" | "or", "items": [...]}`, each item a condition or a group `{"op": ..., "items": [conditions]}`; at most 50 conditions. A condition is `{"prop": p, "cond": c, "value": v}`, where `p` is a property ID or `title`, `star` or `done`, `c` an operator of section 6.1 (`contains`, `not_contains`, `is`, `is_not`, `starts_with`, `ends_with`, `empty`, `not_empty`, `eq`, `ne`, `lt`, `le`, `gt`, `ge`, `checked`, `unchecked`, `before`, `after`, `on_or_before`, `on_or_after`, `within`, `any_of`, `none_of`, `all_of`, `group_any_of`), and `v` a string, number, list of option IDs or status groups, or a date: `{"date": "YYYY-MM-DD"}` or `{"rel": r, "n": N}` with `r` one of `today`, `tomorrow`, `yesterday`, `this_week`, `last_week`, `next_week`, `this_month`, `last_month`, `next_month`, `this_year`, `last_year`, `next_year`, `past_days`, `next_days` (`n` only for the last two).
  - `sorts`: at most 10 of `{"prop": p, "dir": "asc" | "desc"}`, `p` a property ID, `title` or `star`.
  - `group`: null or `{"prop": id, "by": b, "hide_empty": bool, "hidden": [keys]}`; `by` is `option`, `status_group`, `day`, `week`, `month`, `year` or `due` (Overdue, Today, Tomorrow, This week, Later, No date); `hidden` lists the groups (option IDs, `none`, …) left out, which the board uses for hidden columns. The board's columns are its grouping.
  - `props`: the visible properties in order, `[{"id": id, "width": px | null}]`; `id` may be `title` to keep the width of the title column.
  - `calcs`: `{id: calc}` for property IDs and `title`, `calc` one of `count_all`, `count_values`, `count_empty`, `count_unique`, `percent_empty`, `percent_not_empty`, `sum`, `average`, `median`, `min`, `max`, `range`, `earliest`, `latest`, `date_range`, `checked`, `unchecked`, `percent_checked`, `percent_done`.
  - `show_done`, `done_last`, `freeze_title`: bool. `card`: `{"size": "small" | "medium" | "large", "cover": bool}`.
- **`reminders`** (items) and **`default_reminders`** (datasets): at most 10 entries. `{"before": minutes}` (0 to 40 320) applies to a due value with a time; `{"days": n, "at": "HH:MM"}` (0 to 28 days before) to a date-only one. Entries of the other kind stay stored but do not fire, so switching a due value between the two forms and back keeps them.

### 4.9 Comparing names

Names are compared, and deterministic IDs and colours are derived (section 5.5), on the folded name: the trimmed name in Unicode NFC, lowercased with the default Unicode mapping (Python `str.lower()`, JavaScript `toLowerCase()`). Not full case folding, which JavaScript does not have, so both sides fold identically.

## 5. Sync protocol

The protocol of K-Notes (its SPEC section 5) applies unchanged except where this section says otherwise: the per-user change counter, ops with `upsert` and `purge`, `base_seq` and `edited_at`, push in batches of at most 200 ops and about 1 MB, `applied` / `gone` / `rejected` results, idempotent replays through `applied_ops`, the pull window of 1000 changes, SSE `change` events with a 25-second heartbeat, and the client's outbox, coalescing, apply rules, triggers, status display and auth edge cases.

### 5.1 Entities

Op entities: `dataset`, `property`, `option`, `item`, `attachment`, `page`, `row`, `column`, `block`. A pull returns `changes` with the keys `datasets`, `properties`, `options`, `items`, `attachments`, `pages`, `rows`, `columns`, `blocks`.

### 5.2 Values and multi-select

- An op sets one property value with the field `value:<property id>`. The server keeps field metadata per value under the same name, so edits of different properties of one item merge without conflict. `null` clears a value.
- A multi-select value is sent as a change, `{"add": [ids], "remove": [ids]}`, which the server applies to the stored set. Two devices adding different tags offline both keep their tag. When the outbox merges an unsent op for the same value, the changes combine: `add = new.add ∪ (old.add − new.remove)`, `remove = new.remove ∪ (old.remove − new.add)`.
- A multi-select value may also be sent as a plain list, which replaces the set (a new item, a duplicate). A change sent for a property that is not a multi-select is read as the list in `add`, then coerced.
- A value for a `created`, `edited` or `completed` property is dropped.
- A string written to a select or status property that is not shaped like a UUID is not an option ID: it is read as text and coerced, so text written offline survives a conversion to options. A string written to a text, url, email or phone property that is the ID of one of the property's options, live or tombstoned, is dropped rather than stored as text.
- **Coercion on write.** A value whose shape does not fit the property's current type (written offline before a type change, for example) is converted as if it came from the type its shape suggests (a string from text, a number from number, a boolean from checkbox, an object with `start` from date, a list from multi-select), using the conversion rules of 5.5. If that fails, the value is dropped and the op is still `applied`.
- A value for a property that does not belong to the item's dataset (any more) is dropped silently.
- An option id that does not exist (any more) is dropped from the value.

### 5.3 Merge rules

The field rules of K-Notes 5.4 apply to every field of every entity. Content fields, whose losing value is kept in a conflict copy, are an item's `title`, `body` and the values of its `text` properties. Everything else, including names, view settings and layout, is settled silently by the later edit.

### 5.4 Conflict copies

As in K-Notes 5.5, per item: the copy starts from the item as it was before the batch, overlays the losing content values, gets new IDs for itself and its attachments (same blobs), `conflict_of` set, `starred` false, and a position right after the original. Subtasks are items of their own and are not copied with their parent.

### 5.5 Derived changes

These ops change other rows as well. The server applies the consequences in the same transaction, stamped with the op's device and time. The client applies the same rules locally without recording extra outbox entries, so the interface is right offline; the next pull brings the server's identical result. When such an op is answered `gone` or `rejected`, the client throws its local copy away and pulls everything again (as after a restore in K-Notes). Both implementations are tested against the vectors in `shared/fixtures/`.

- **A property's type changes.** Every item's value is converted by the table below. Converting into select, multi-select or status creates the missing options with deterministic IDs (UUIDv5 with the property id as namespace and the case-folded name as name) and colours (the palette entry at FNV-1a 32-bit of the case-folded name modulo the palette size), so the client and the server create the same rows. Converting away from those types tombstones the options. Changing to `created`, `edited` or `completed` drops the stored values, which these types take from the item instead; changing away from them starts empty. (Decided by the owner on 2026-12-26.)
  - The new options are ordered by folded name (section 4.9) and placed after the property's last option. The deterministic ID is UUIDv5 of the UTF-8 folded name; the colour is the palette of section 12 in its listed order, indexed by FNV-1a 32-bit of those bytes. The name is the trimmed spelling found first when the items are taken in order of `id`. A client converting offline may lack items the server has, so the server's rows win on the next pull; the IDs are what must agree. An option whose deterministic ID belongs to a tombstone (from an earlier conversion away and back) is brought back to life rather than created; a live option with that ID but another name since a rename is used as it is.
- **A property is purged.** Its values are removed from the items and a role pointing at it is cleared. View settings that mention it ignore it from then on.
- **An option is purged.** It is removed from every value that holds it.
- **An item moves to another dataset** (`dataset_id` changes). Each value is kept when the target has a property with the same name (compared case-insensitively) and the same type, and dropped otherwise; select, multi-select and status values map to the target's options by name, creating missing options as in a type conversion, except that a created status option keeps the group and colour of the source option, so a done item stays done. Its subtasks move with it; a subtask moved on its own becomes a top-level item. `completed_at` is kept when the item is done in the target dataset and cleared otherwise. The client asks for confirmation when values would be dropped, naming them.
- **An item is purged.** Its subtasks and attachments are tombstoned.
- **A dataset is purged.** Its properties, options, items and attachments are tombstoned, and so are the blocks that show it and the link blocks that point at it; columns and rows left empty by that are tombstoned too.
- **A page is purged.** Its rows, columns and blocks are tombstoned, link blocks on other pages that point at it too (with the columns and rows that leaves empty), and the profile's `home_page_id` is cleared if it named the page.

Conversion table (anything not listed drops the value, after the confirmation dialog has said how many values that is):

| From → to | Rule |
| --- | --- |
| any → text | The displayed text: numbers without grouping, dates as stored, option names joined with ", ", checkbox as "true"/"false", rating as the digit |
| text → number | Trimmed, spaces removed, `,` or `.` as decimal point |
| text → select, status | The trimmed text becomes an option (status options go to `todo`) |
| text → multi | Split on `,`, each trimmed part an option |
| text → checkbox | "true", "yes", "1", "x" (any case) are true, everything else false |
| text → date | An ISO date or date-time |
| text ↔ url, email, phone | Kept when valid for the target |
| select ↔ status | Options kept; new status options go to `todo` |
| select, status → multi | A one-element list |
| multi → select, status | The first option by position |
| number ↔ rating | Rounded and clamped to 1–5; 0 or less is dropped |
| checkbox → select, status, multi | Checked becomes an option named "Yes" in the account's language (`locale`, else `device_locale`, else English), which both sides know from the profile; the word comes from `backend/app/locales` and the same text in the client's locale files |

Exact forms, so both sides produce the same text and numbers:

- A number as text: plain decimal notation, never an exponent, with the shortest digits that read back as the same number (`5`, `0.1`, `10000000000000000`).
- A date range as text: `start/end`, as in ISO 8601.
- Text to number: after removing spaces, it must match an optional sign, digits, and optionally one `.` or `,` followed by digits.
- Number to rating: rounded half up (`2.5` becomes 3), then clamped to 5; a result of 0 or less is dropped.

### 5.6 Layout rules

- A column or row can be purged only when it has no live children; otherwise the op is `rejected` with `not_empty`. A block or column pointing at a tombstoned parent is `rejected` with `parent_gone` and stays where it was.
- A client that finds an empty column or row (left behind by concurrent edits) purges it; this is idempotent.
- A row with more than four columns after concurrent edits is drawn as it is; the interface does not create a fifth.

### 5.7 Trash purging

The hourly background task purges items, datasets and pages whose `trashed_at` is older than the trash period (never when it is `0`), through the merge service. Afterwards it deletes blob files that no live attachment or image block of that user references.

### 5.8 Local tables and derived fields

Dexie tables: `datasets`, `properties`, `options`, `items`, `attachments`, `pages`, `rows`, `columns`, `blocks`, `blobs`, `outbox`, `meta`. Items carry derived local fields that are never sent: `searchText`, `done` (from the role), `dueDate` (the date part of the due value), indexed for Today and Upcoming, and recomputed when the item, its dataset's roles or a status option's group change.

## 6. Views

### 6.1 View settings

A view is the way a dataset block, or a dataset's own screen, shows the dataset. Its settings are fields of the block or dataset row, each merged on its own:

| Field | Meaning |
| --- | --- |
| `layout` | `list`, `table`, `board` or `gallery` |
| `filter` | Conditions joined by `and` or `or`, with one level of groups, each group joined by `and` or `or` |
| `sorts` | Ordered list of property (or `title`, `star`) and direction |
| `group` | Property to group by, the bucket for dates, whether empty groups are hidden |
| `props` | Visible properties in order; for tables also column widths |
| `calcs` | Calculation per property: table footer, group headers, board column footers |
| `show_done` | Whether done items are shown (the list layout keeps them in its Done section) |
| `done_last` | Done items after the others when sorting |
| `freeze_title` | Tables: whether the title column stays in place while the others scroll sideways; on by default |
| `card` | Gallery and board: size (small, medium, large), whether to show the cover |

The client evaluates views with pure functions in `frontend/src/query/` (no Vue, no Dexie), unit-tested in depth.

- **Filter conditions** per type: text (contains, does not contain, is, is not, starts with, ends with, is empty, is not empty); number and rating (=, ≠, <, ≤, >, ≥, empty); checkbox (checked, not checked); date (is, before, after, on or before, on or after, within, empty) with relative values (today, tomorrow, yesterday; this, last and next week, month and year; the past or next N days), relative to the device's local date and the profile's week start; select and status (is any of, is none of, empty; status also by group); multi (contains any of, contains all of, contains none of, empty); star; done; title; created, edited and completed like dates.
- **Sorts** apply in order. Without sorts, the manual order (`position`) applies and items can be dragged.
- **Grouping** by select or status (by option, in option order; status optionally by group), multi (an item appears in each of its groups), checkbox, rating, date (by day, week, month or year; the due property also by "Overdue, Today, Tomorrow, This week, Later, No date"), created, edited, completed. Group headers show the name, the count and the group calculation. Whether a group is collapsed is kept on the device.
- **Calculations**: count all, count values, count empty, count unique, percent empty, percent not empty; for numbers and ratings sum, average, median, minimum, maximum, range; for dates earliest, latest, range; for checkboxes checked, unchecked, percent checked; percent done (any dataset with a done role).

### 6.2 List layout

As in Google Tasks and in the mockup: a row per item with the done checkbox (when the dataset has a done role), the title, a second line with the visible properties (due date, chips, counts of subtasks and attachments) and the star on the right. Subtasks sit indented under their parent. Done items gather in a collapsed "Done (N)" section at the bottom, open or closed per device, as checked items do in K-Notes. An "Add" row at the top (desktop); a floating button on phones. Rows are separated by hairlines. Keyboard: Enter in a title adds an item below, Tab makes the item a subtask of the one above, Shift+Tab lifts it back, Backspace in an empty title removes it, arrow keys move between rows. Without sorts, rows are reordered by dragging (`vue-draggable-plus`, as checklist items in K-Notes); dragging right onto an item makes a subtask.

Due dates read "Today", "Tomorrow", "Yesterday" or a short date, in `danger` when past (for a date-time, when the time has passed; for a range, when its end has), in `ink` and weight 500 when today or under way.

### 6.3 Table layout

A header row stays in place while scrolling, and so does the title column unless `freeze_title` is off ("Freeze the first column" in the options of a table). Columns can be resized and reordered by dragging; widths are saved in `props`. Cells are edited in place: text and numbers by typing, which a click in the cell starts with the cursor where it landed, the other types in a small editor (popover on desktop, bottom sheet on phones). Keyboard: arrow keys move between cells, Enter edits, Escape cancels, Tab moves on, Space toggles a checkbox, typing starts editing. The marked cell is cleared when the focus leaves the table. Pasting several lines into the title column creates items. A "New" row at the end of each group; group headers stay in place while their rows scroll; a footer with the calculations. Rows are virtualised (section 14). On phones the table scrolls sideways too, and a frozen title column is at most 160 px wide there.

### 6.4 Board layout

Columns by a select, status or checkbox property (status: one column per option), plus "No value" when needed, in option order; columns can be hidden in the settings. Dragging a card to another column sets the value; within a column, without sorts, it sets the position. Column headers show the colour, the name, the count and an add button; footers show the chosen calculation. A card shows the cover (first image attachment, if `card` says so), the title, the visible properties and the counts of subtasks and attachments. On phones each column takes 84 % of the width and snaps when scrolled sideways.

### 6.5 Gallery layout

The masonry grid of K-Notes (`useMasonry`) with cards of the chosen size: the cover (first image attachment), the title and the visible properties. Two columns on phones.

### 6.6 Evaluation rules

The exact meaning of view settings, so that every view behaves the same on every device. Tested in depth in `src/query/`.

- **What a view holds.** The top-level items of its dataset that are not in the trash. Filters, sorts, grouping and calculations apply to them. Subtasks are never filtered, sorted, grouped or counted on their own: they follow their parent in manual order (list and table) or show as a count on its card, and with `show_done` off, done subtasks are hidden too.
- **`show_done` off** removes done items before anything else, calculations included. **`done_last`** puts done items after the others, with or without sorts. The list layout keeps done items in its Done section either way.
- **Text conditions** (`title`, text, url, email, phone) compare folded text, ignoring case and diacritics as search does. `is` and `is_not` compare the whole folded text. An empty value is a missing value or one that is empty after trimming.
- **Comparisons** (`eq` to `ge`, `before`, `after` and their `on_or_` forms) never match an empty value; `ne` and `is_not` match it. `none_of` matches an empty value; `any_of`, `all_of` and `group_any_of` do not. A missing checkbox, star or done counts as unchecked. A condition still waiting for its value (no text, no number, no date, no options chosen) is left out, as is one naming a property that is gone.
- **Dates** compare by the date of `start`; a time does not count. `created`, `edited` and `completed` use the device's local date of their timestamp. A relative value stands for a range of days: `today`, `tomorrow`, `yesterday` one day; weeks start on the profile's `week_start`; `past_days` with `n` is today and the `n` days before it, `next_days` today and the `n` days after it. `is` and `within` match a date in the range, `before` a date before its first day, `after` after its last day, and the `on_or_` forms include the range.
- **Sorts** compare text with `Intl.Collator` in the interface language with numeric ordering; options by their position (a multi-select by its first option, then by count); checkboxes and the star with unchecked first in ascending order; dates by `start`, a date before a date-time on the same day. Empty values come last in both directions. Ties go to the next sort, then to manual order (`position`, then `id`).
- **Groups** come in this order: options in option order, status groups `todo`, `progress`, `done`; unchecked, checked; ratings 1 to 5; dates oldest first; the due buckets in their listed order (a range under way is in "Today"; "This week" is the days after tomorrow up to the end of the current week, "Later" everything after). "No value" comes last. Option groups and status groups are shown even when empty unless `hide_empty` is on; date and rating groups appear only with items. Within a group items keep the view's order.
- **Calculations** run over the items of the view or of the group. `count_values` counts items with a value and `count_unique` distinct values (distinct options for a multi-select); percentages are of `count_all` and 0 for no items; `range` is maximum minus minimum; `date_range` the days between the earliest and latest `start`; `percent_done` the share of done items. A calculation with nothing to work on shows nothing.

## 7. Pages

### 7.1 Layout

A page is a list of rows; a row has one to four columns side by side; a column is a stack of blocks. Column widths are twelfths, at least 2/12. The columns of a row end on one line: the last block of each column stretches to the row's height, unless it is a link, text or divider block, which would only be an empty box when stretched. Each block has its own height (dragged at its bottom edge, which shows a handle in editing mode, 160 to 1200 px in steps of 8; or chosen in the block menu as Small, Medium or Large, 0.6, 1 and 1.5 times the default, so it can be set on touch screens too; content beyond it scrolls inside the block, and where the block has nothing left to scroll, the page does); null is the default of the kind. For the last block of a column the height is the least it has: a list, board, gallery or agenda there grows with its content and the page scrolls, while a table keeps the height and scrolls inside. (Decided by the owner on 2027-01-02.)

Below 1024 px of viewport width the columns of each row stack, and on phones every block takes the full width, in reading order: row by row, and within a row column by column from the left. Every block then keeps its own height, the last ones too. Dragging blocks and column gaps is offered only where columns are side by side; the Move commands of the block menu (7.2) work everywhere.

### 7.2 Editing

A page has two modes. It opens for viewing: the blocks show their content, and working with the data in them (ticking and adding items, opening items, links and web pages) needs no mode. "Edit page" (a button in the page header, in the page menu on phones) switches to editing, which shows every tool of this section at once, without hover: the grips, the gaps between columns, the block heights, the block menus, "Add block", the view tools of dataset blocks (7.3), and the heading, text and caption fields. "Done" or Escape goes back to viewing. A page without blocks opens in editing mode. The mode belongs to the screen, is not synced and is not kept. The page's name, icon and colour are never edited in place, in either mode: the page menu has Rename and "Icon and colour", as a dataset's menu does, and the icon in a page's or dataset's header only shows. (Decided by the owner on 2026-12-26.)

- **Moving a block.** Every block has a grip (⠿) at the start of its header; on touch screens a long-press on it starts the drag. While dragging, an accent line shows where the block will land:
  - beside a column (near the left or right edge of any block in it): a new column there, unless the row already has four;
  - above or below a block: into that column at that place;
  - in the gap between rows, or along a row's top or bottom edge: a new row.
  A block alone in a single-column row has no "same column": above or below it means a new row.
- **Widths.** A new column takes half the width of the column it was dropped beside (if that one is narrower than 4/12, half of the widest column instead); the other columns keep theirs. A column that loses its last block disappears and its width goes to the neighbour on its left (or right). Moving a block that is alone in its column within the same row moves the column with its width. Dragging the gap between two columns changes the ratio of those two in twelfths, showing it while dragging ("1 : 2").
- **Without a pointer.** The block menu offers Move up, Move down and Move to a new row, so the layout can be changed from the keyboard and on touch.
- **Adding.** "Add block" (in the page header, and at the end of the page; on an empty page also while viewing, where it switches to editing) opens a dialog with the twelve kinds and the fields of the chosen one; the block goes to a new row at the end of the page. Adding a dataset block offers the existing datasets and "New dataset…".
- **Header.** "Show header" in the menu of a dataset, screen, clock, weather, web, countdown or calendar block hides its header while viewing. Editing always shows it, for the grip, the menu and the tools, but with the icon and the name muted and a crossed-out eye after them ("Hidden while viewing") that turns the header on again. A block whose header is all it has to show (a missing dataset, weather or calendars turned off by an admin) always shows it, never muted.
- **Removing.** "Remove from page" in the block menu, with Undo. It never deletes the dataset. A text block with something written in it asks for confirmation first, because no trash keeps it.

Layout changes are ops like any other (rows, columns and blocks are synced entities) and work offline.

### 7.3 Dataset block

Header: grip, the dataset's icon and name (a link to its screen), and while viewing a short summary of the view (layout, filter, grouping) in `muted`; a table's calculations are chosen only while editing, and while viewing its footer shows the results, or is left out when there are none; while editing the tools take its place: Filter, Sort, Group, Properties and a menu (layout, show done, card size, open the dataset, duplicate the block, move, remove). The tools open popovers on desktop. On phones one button opens them all in a bottom sheet, and so it does in a block too narrow for them (under 400 px), there in a dialog. The body is the layout of section 6 with the block's own view settings. Default height: 420 px. The same dataset may appear in any number of blocks, on one page or many, each with its own settings.

When the block's dataset is in the trash, the block shows its name with "In the trash" and a Restore action; archived, it shows "Archived" and a link to it.

### 7.4 Heading and text blocks

A heading (weight 600, one step above body text) and a text block in the format and editor of the notes (section 4.5, with its format menu), both edited in place in editing mode and read-only while viewing; the checkboxes of a checklist work in both. No border. A text block may have a background (`background`, a palette key shown as a light tint) and may stay editable while viewing (`always_edit`, off by default); both are chosen when adding it and changed with Edit in its menu. (Rich text decided by the owner on 2026-12-26, the background and editing while viewing on 2027-01-02.)

### 7.5 Link block

A tile with an icon, the title and a second line: a page ("Page"), a dataset ("Dataset · N items") or a web address. Pages and datasets open in the app; web addresses open in a new tab with `rel="noopener noreferrer"`.

### 7.6 Image block and divider

An image uploaded like an attachment (section 9), cover-fitted into the block's height (default 220 px), with an optional caption under it; tapping it opens the image viewer of K-Notes. A divider is a hairline across the column, or empty space, with an optional short label in the middle; both are chosen when adding it and changed with Edit in its menu. A heading may have an icon in a palette colour before its text, chosen from the icon and colour picker of datasets beside the heading in editing mode. (Decided by the owner on 2026-12-26.)

### 7.7 Web block

An embedded web page: an `iframe` with `sandbox="allow-scripts allow-same-origin allow-forms allow-popups"` (never top navigation), `referrerpolicy="no-referrer"` and `loading="lazy"`. Header: grip, title, address, "Open in a new window", "Reload", menu. With the header hidden, "Open in a new window" and "Reload" lie over the top corner of the page instead: on hover or keyboard focus with a mouse, always on touch screens. Default height 400 px.

Limits accepted by the owner, and said in the dialog that adds the block: many sites forbid being embedded, and the browser does not tell the page, so "Open in a new window" is always there; signing in inside the frame usually fails because browsers block third-party cookies, except for services on the same site as the instance (such as `ha.example.com` next to `tasks.example.com`); offline, the block shows only its title and the link. The app's own Content-Security-Policy allows `frame-src 'self' https:` at all times, because the service worker keeps `index.html` with the headers it was first fetched with (the captcha lesson of K-Notes). When an admin turns web blocks off, clients hide "Web" in the add dialog and show existing web blocks as link tiles; the server keeps the rows.

### 7.8 First run

A new account gets, from the server and in the language of its `device_locale` (English without one): a dataset "My tasks" made from the Tasks template, and a page "Overview", set as the home page, with that dataset in a list block. This happens for every way an account is made (setup, registration, invite, OIDC auto-provisioning), through the merge service as the device `server`. The server keeps its own copy of the Tasks template for this; the names come from `backend/app/locales`. The app opens the place last opened on the device; the first time, the home page. The profile setting `start_screen` can make it always open the home page (Today when there is none), Today, Upcoming or Starred instead (decided by the owner on 2027-01-02). The logo in the top bar and the drawer leads to the home page, or to Today when there is none. (Decided by the owner on 2026-12-26.)

### 7.9 Screen block

Today, Upcoming or Starred (section 12) on a page, called "Agenda" in the add dialog: the screen's list, with its groups, checkboxes, stars and the dataset of each item, in a block with a header (the screen's icon and name, a link to the screen) and its own height (default 420 px). Which of the three it shows is chosen when adding it and changed with Edit in its menu. (Decided by the owner on 2026-12-26.)

### 7.10 Clock block

The current time, from the device's clock, so it runs offline. Chosen when adding it and changed with Edit in its menu: a digital or an analog face, whether the seconds show, the time zone (the profile's or any other) and whether the zone shows. Header: grip, a clock icon, menu. A digital face shows the time large, in the profile's time format; an analog face is a round dial with hour marks, the hands in `ink` and the second hand in `accent`, with the time written under it for screen readers. Under it the date and, unless turned off, the zone line: the city of the zone and its offset ("Prague · UTC+1"), and in a zone other than the profile's also the difference ("New York · UTC-5 · -6 hr"). Default height 220 px. (Decided by the owner on 2026-12-26.)

### 7.11 Weather block

The weather at one place, from Open-Meteo (free, without a key or an account), asked by the server so that the browser talks only to the instance and the app's connection policy stays `self`. The place is found by name: the add dialog searches as the user types (`GET /weather/places?q=…&lang=…`, Open-Meteo's geocoding), and the block keeps the chosen name and coordinates; the device's location is never used. Chosen when adding it and changed with Edit in its menu: the place, "Now" or "Now and 5 days", and °C or °F (a new block starts in °C), and plain or coloured icons (a new block starts coloured: the sun `amber`, the moon `indigo`, clouds and fog `graphite`, drizzle, rain and showers `blue`, freezing rain and snow `cyan`, a thunderstorm `violet`).

`GET /weather?lat=…&lon=…` returns the current temperature, apparent temperature and weather code, and the date, weather code and lowest and highest temperature of today and the next five days, always in °C; the client converts. The server keeps each answer in memory for 30 minutes per place rounded to 0.01°, sends Open-Meteo nothing but the coordinates or the search text and the language, and answers only signed-in users. When Open-Meteo cannot be reached it answers 502 `weather_unavailable`; when an admin turned weather blocks off, 403 `weather_disabled`.

Header: grip, the icon of the current weather, the place's name, menu. Body: centred in the room the forecast and the footer leave, the current temperature large with the icon and a short description of the weather code (clear, partly cloudy, cloudy, fog, drizzle, rain, freezing rain, snow, showers, thunderstorm), "Feels like" and today's high and low; with the forecast, the next five days in a row of weekday, icon, high and low. The client asks again every 30 minutes while the page is open and keeps the last answer on the device, so offline or when the service fails the block shows it with the time it was fetched. A footer line reads "Updated 14:30 · Open-Meteo", the attribution its licence asks for, linking to open-meteo.com. Default height 160 px, with the forecast 240 px. When an admin turns weather blocks off, the add dialog hides them and existing ones show only the place's name. (Decided by the owner on 2026-12-26.)

### 7.12 Countdown block

The time left until a date, from the device's clock, so it runs offline. Chosen when adding it and changed with Edit in its menu: a title, an icon and colour (from the picker of datasets; a new block starts with an hourglass in `graphite`), a date with an optional time, whether it counts only days, also hours and minutes, or also seconds, whether it repeats every year, and whether the date shows. Header: grip, the icon, the title, menu; with the header hidden the title stands above the count.

The date is read in the profile's time zone, as due dates are, and without a time it means the start of the day. Counting only days compares calendar days: "42" over "days", and the words Tomorrow, Today and Yesterday for the nearest ones. Once the date has passed the block counts up ("12 days ago", or "Elapsed" above hours and minutes). A yearly one shows the first occurrence that is not before today, never one before the date itself, so it moves on the day after; 29 February falls on 28 February in other years. It sends no notification; reminders belong to items. Default height 220 px. (Decided by the owner on 2027-01-02.)

### 7.13 Calendar block

The next days of one to five calendars, each given by the address of an iCalendar (`.ics`) file with a name and a palette colour. It is read-only: nothing is imported, changed or reminded of. Chosen when adding it and changed with Edit in its menu: the calendars, the range (today, 7, 14 or 30 days), whether the location and the tags show, and optionally the tags it is limited to: then only events with at least one of them show, from all of its calendars. Tags are the names in `CATEGORIES`, where K-Calendar puts its own, and are compared without regard to case. They are written in one field, separated by commas; for a block that has events the tags found in them are offered under it. `webcal://` is stored as `https://`, an address without a scheme gets `https://`, and one with a user name or password is refused.

`POST /calendar/events` with `{"url": …}` returns the events of one address from today on for 32 days, at most 500, as wall-clock times in the profile's time zone, with when it was fetched; the block filters its range and its tags. It is a POST because the address of a private calendar is a secret that must not end up in logs. The server fetches the file, expands repeating events as K-Calendar does (its section 5: exceptions, moved and cancelled occurrences, Windows time zone names, daily to yearly rules; an event that cannot be read is left out) and keeps the answer in memory for 15 minutes.

Fetching follows K-Calendar section 10: an address that resolves to a loopback, private, link-local or otherwise not public address is refused unless `APP_ALLOW_PRIVATE_SUBSCRIPTION_URLS=true`, the resolved address is checked on every redirect hop and is the one connected to, only http and https are allowed, and the response is capped at 10 MB and the request at 30 seconds. Failures are told apart as `calendar_private`, `calendar_invalid` (not an iCalendar file) and `calendar_unavailable`.

Header: grip, icon, the calendar's name when there is only one and "Calendar" otherwise, menu. A calendar without a name goes by the host of its address. Body: a list of the days that have events, under Today, Tomorrow or the date; no month grid. Each event has its calendar's colour, title, time, location and tags, as neutral labels because the file has no colours for them, at most three and then "+N"; all-day events come first, an event over several days is on each of them, and what is over is muted. Clicking an event opens its detail: the date and time, location, calendar, all tags and the description, as text with its web addresses as links. Under the list stand the calendars that cannot be shown with the reason, and "Updated 14:30". The client asks again every 30 minutes while the page is open and keeps the last answers on the device, so offline or when a calendar cannot be reached its last events stay. Default height 320 px. When an admin turns calendar blocks off, the add dialog hides them and existing ones show only their header. (Decided by the owner on 2027-01-02.)

## 8. Datasets

### 8.1 Library and dataset screen

The drawer lists the datasets (icon in the dataset's colour, name, and the count of items not done unless `show_count` is off) in manual order. A dataset's screen shows: the dataset name and counts; "On pages: …" with links; the actions Properties, Add to page and a menu (rename, icon and colour, show count in the side panel, save as template, archive, move to trash); a segmented layout switch; the tools of section 6; the dataset in its own view, which is saved on the dataset and so follows the user across devices.

### 8.2 Templates

Built-in templates are definitions in `frontend/src/templates/` with names from the locale files; creating a dataset copies them into new rows:

| Template | Properties (role) | View of the dataset screen |
| --- | --- | --- |
| Tasks | Done (checkbox, done), Due (date, due) | List |
| Tasks with priority | Done, Due, Priority (select: High, Medium, Low), Tags (multi) | List |
| Shopping | Bought (checkbox, done), Quantity (text), Shop (select) | List grouped by Shop |
| Books | Status (status: Want to read, Reading, Read; done), Author, Rating, Finished (date), Genre (multi), Pages (number) | Table grouped by Status |
| Films and series | Status (Want to watch, Watching, Watched; done), Type (select: Film, Series), Rating, Year (number without grouping), Genre (multi) | Gallery |
| Wishlist | Bought (checkbox, done), Price (number, currency), Link (url), For (select) | Table with the sum of Price |
| Recipes | Category (select), Time (number, unit min), Rating, Source (url), Tags (multi) | Gallery |
| Project | Status (Not started, In progress, Done; done), Due (date, due), Priority (select) | Board by Status |
| Blank | none | Table |

The currency of the templates follows the device's region where a small table in the templates module knows it, and is EUR otherwise. "Save as template" copies a dataset's properties, options, roles and view (never its items) into a dataset of kind `template`; the New dataset dialog lists them under "My templates" and can rename and delete them.

### 8.3 Properties

The Properties action and the column menus open the property editor: name, type (the fourteen types as tiles), role (none, Done for checkbox and status, Due for date), options with drag handles, colours from the palette and, for status, the three groups, and Delete. Changing the type first says how many values will be converted and how many dropped; a property without values changes at once. (Decided by the owner on 2026-12-26.) Deleting a property or an option asks for confirmation and offers Undo.

### 8.4 Items

- **Detail panel.** Opening an item shows its detail beside the content on desktop (right, resizable 320 to 720 px, width kept on the device), over it below 1024 px, and full screen on phones with a back arrow. Contents: the done checkbox, the title, the star; all properties as rows of icon, name and value, editable in place, with the reminders under the due date (properties are added only through Properties, decided by the owner on 2026-12-26); subtasks with their checkboxes and due dates, "Add subtask"; notes (section 4.5); attachments (image thumbnails, files with size and download); created and edited times; a menu with Move to…, Duplicate, Move to trash. The open item is in the URL (`?item=<id>`), so Back closes it. An item opened while another is open takes its place, in the history too, so closing the panel once always closes it. (Decided by the owner on 2027-01-02.)
- **Subtasks** are items with `parent_id`, with all properties of their dataset, shown under the parent in list and table layouts and counted ("1/3") on cards. A subtask cannot have subtasks. Today, Upcoming and Starred show subtasks as items of their own, with the parent's title as context.
- **Moving** (Move to…, or dragging an item onto a block of another dataset): section 5.5, with a confirmation that names the values that would be dropped.
- **Duplicate** copies the item with its values, notes, subtasks and attachment references.
- **Multi-select** in every layout (long-press on touch; Shift-click and Ctrl/Cmd-click on desktop; the rectangle selection of K-Notes in the gallery): a selection bar with the count, Done, Star, Set property…, Move to…, Duplicate, Move to trash.
- **Context menu.** On desktop a right click on an item, in any layout and on Today, Upcoming and Starred, opens a menu at the pointer with Open, Star, Move to…, Duplicate and Move to trash (Restore in the trash), for that item alone. A field already being written in keeps the browser's menu; touch has none, a long press selects. (Decided by the owner on 2026-12-26.)
- **Gestures on phones** in the list layout: a swipe right toggles done (when the dataset has a done role), a swipe left moves the item to the trash, with Undo; the row follows the finger over a `success` or `danger` background; a short buzz on Android when the action is passed. Long-press starts selection or dragging as in K-Notes.

## 9. Images and files

Images follow K-Notes section 6 unchanged: processed on the device (longest edge at most 2560 px, re-encoded to JPEG 0.85 when resized or larger than 1 MB, GIFs untouched), identified by SHA-256, stored locally in `blobs` and uploaded in the next sync cycle, checked with Pillow on the server, cached as immutable, readable only by users linked to the hash, downloaded automatically unless the device setting "Download images on demand" is on, and shown through object URLs only while on screen.

Other files:

- **Allowed types** are an instance setting, a list of extensions; the default is `pdf, txt, md, csv, rtf, odt, ods, odp, doc, docx, xls, xlsx, ppt, pptx, epub, zip`. The server checks the extension and the size; it does not look inside.
- **Served safely.** `GET /blobs/{hash}` for a file answers with `Content-Disposition: attachment` and the stored name, the stored MIME type only for a fixed list of harmless types (otherwise `application/octet-stream`), `X-Content-Type-Options: nosniff` and `Content-Security-Policy: sandbox`. A file is never shown inline in the app.
- **On demand.** Files are not downloaded to every device. Opening one downloads it and keeps it in `blobs`; device settings show the space downloaded files take and can remove them. Files attached offline wait in the outbox like images.

Storage quotas count as in K-Notes (section 7 there): the text of the user's items, values, notes, names and block texts, plus each stored blob once.

## 10. Reminders and notifications

Ported from K-Calendar (its sections 8 and 14), adapted to items:

- An item's `reminders` is a list. For a due value with a time: minutes before it (at the time, 5, 10, 15, 30 minutes, 1 hour, 1 day, or custom). For a date-only due value: a time of day on the day itself or a number of days before (default 9:00 on the day). A dataset's `default_reminders` is copied to an item when it first gets a due date. Due values are interpreted in the profile's time zone (`timezone`, set at sign-up from the device and editable; the device-zone banner of K-Calendar appears when they differ).
- The server keeps a non-synced schedule row per item reminder with `next_fire_at_utc`, recomputed by the merge service whenever an item's due value, reminders, done state, trash state or dataset roles change, and for all of a user's items when their time zone changes. Done, trashed and archived-dataset items do not remind. The background loop wakes every 30 seconds; a reminder more than 15 minutes late is skipped; delivery is logged in `notification_log` (unique per reminder and occurrence) and retried up to three times.
- Channels are per user: Web Push to every subscribed device (VAPID keys generated on first start; subscribe in settings with the iOS Home Screen hint of K-Calendar; dead subscriptions deleted on 404 or 410), and e-mail when the user turned it on and SMTP is configured. The payload has the item title, the due time and the dataset name; tapping it opens the item.
- E-mail: the mail server is set by an admin as in K-Calendar, with the test button and the HTML template in the look of the app. With e-mail configured, invites and password reset links can also be sent by e-mail (K-Calendar section 6); without it every e-mail feature disappears from the interface.
- Texts for push and e-mail are rendered on the server in the recipient's language (`locale`, else `device_locale`, else English) from `backend/app/locales/`.

## 11. Authentication and accounts

K-Notes section 7 applies unchanged: first-run setup, invites, open registration, OIDC with the same resolution order and the rule against linking unverified e-mail, Argon2id passwords, sessions, CSRF origin check, TOTP with recovery codes, API tokens with `read` and `write` scopes that never reach account, security or admin endpoints, the admin area with its two guards, deleting one's own account, lost passwords and the CLI (`reset-password`, `disable-totp`, `make-admin`, `disable-captcha`), storage quotas, the captcha with its four providers and its same-origin frame, and secrets stored only as hashes. Token prefix: `tsk_`.

Additions: password reset and invites by e-mail when SMTP is configured (K-Calendar); the admin's instance settings of section 3; the instance status shows version and whether OIDC, SMTP and push are configured. Like the settings, the administration is split into tabs, as in K-Notes and K-Calendar: Users (invites and the user list), Sign-in (registration and the captcha), Limits (the default storage quota, the instance limits, and web and weather blocks), E-mail (the mail server and the test e-mail) and Instance (the status). (Decided by the owner on 2026-12-26.)

Security headers as in K-Notes: a Content-Security-Policy allowing scripts, styles and connections only from the app's own origin, images from `self`, `blob:` and `data:`, frames from `self` and `https:` (web blocks), `frame-ancestors 'none'`; `X-Content-Type-Options: nosniff`; `Referrer-Policy: no-referrer`. All fonts and icons are bundled. The captcha frame keeps its own policy.

## 12. User interface

Vue components styled with Tailwind; dialogs, popovers, menus and selects on Reka UI; icons from Lucide; Geist and Geist Mono, self-hosted. The mockups in the owner's `private/mockups/` show the intended screens; where they and this text differ, this text wins.

### Shell

- **Top bar**: menu button, icon and name, a wide search field, sync status, display options (theme, images on demand), account menu. On phones, as in K-Notes: menu, the search field, sync status, account; the name of a screen, page or dataset stands beside its icon at the top of the content, as on desktop (decided by the owner on 2027-01-02).
- **Drawer**: Today (with the count of items due today or overdue, in `danger` when any is overdue), Upcoming, Starred; Pages, with an add button and the home page marked; Datasets, with an add button and counts; Archive; Trash; storage use at the bottom. The Pages and Datasets sections collapse with a click on their heading; whether a section is collapsed is kept on the device. Adding a page or a dataset opens its section. On desktop it collapses to an icon rail as in K-Notes; below 1024 px it is an overlay opened by the menu button or an edge swipe. Today, Upcoming and Starred can each be left out of the drawer in the preferences, for every device; the screens themselves, the Agenda block and the logo's way to Today stay as they are. (Decided by the owner on 2027-01-02.)
- **Today** groups items due today or earlier and not done into "Overdue" and "Today", where a range stays until it ends; **Upcoming** shows items due later, by day for the next 7 days and by month after that; **Starred** shows starred items not done, grouped by dataset. Each row shows its dataset. Items from archived or trashed datasets do not appear.
- **Search** runs locally over titles, text values, option names, notes, and dataset and page names, ignoring case and diacritics as in K-Notes. Results group by dataset; archived ones apart; trash excluded.
- **Archive** holds archived datasets and pages; **Trash** holds trashed items, datasets and pages, with Restore, Delete forever, Empty trash and the notice of the trash period. Trashing a dataset or a page asks for confirmation first, trashing items does not (decided by the owner on 2027-01-02). Trashing a dataset or page, removing a block, deleting a property or option, moving items and the swipe actions offer Undo in the snackbar.
- **Settings**: as in K-Notes, plus time zone, week start, the notifications section of K-Calendar (push per device, e-mail reminders) and on the device the downloaded files. The profile is in two tabs: **Profile** (name, e-mail, time zone, language, time format, week start, e-mail reminders) and **Preferences** (theme, what the app opens with, which of Today, Upcoming and Starred the drawer shows, whether new datasets show their count and new blocks their header). (Decided by the owner on 2027-01-02.)
- **Browser tab**: its title is the name of the screen, page or dataset, then the app's name ("Overview | <app name>").
- **Keyboard**: `/` search, `n` new item in the focused block or dataset, `Esc` closes the topmost layer, plus the layout keys of section 6.

### Visual design

K-Notes section 9 "Visual design" applies unchanged: the tokens of `tokens.css` (bg, ink, muted, faint, line, line-hover, accent, accent-hover, danger, warning, success, scrim), monochrome first, square corners everywhere except the spinner, hairlines instead of shadows (only floating panels get `--float`), Geist with tabular figures for numbers that read as data and Geist Mono only for codes, small dense type on the type unit `--type`, thin square Lucide icons (stroke 1.6, square caps, mitred joins), thin scroll bars in `line-hover` on a transparent track where the system draws classic ones, quiet state changes with hover only under `(hover: hover) and (pointer: fine)`, reduced motion respected. The shared files `tokens.css`, `base.css` and `ui.css` are copied from K-Notes and kept in step with it; the components `UiSheet`, `UiMenu` and `focus.ts` come from K-Calendar.

Colour belongs to the user's data:

- **Palette.** The 13 hues of K-Calendar (`red`, `orange`, `amber`, `lime`, `green`, `teal`, `cyan`, `blue`, `indigo`, `violet`, `pink`, `brown`, `graphite`), in `palette.css`, serve dataset colours and option colours. A new option gets the hue least used among the property's options.
- **Datasets** show their colour on their Lucide icon only. The icon and colour picker offers all Lucide icons in categories, the basic ones first. Its search ignores case and diacritics and covers the English names and keywords of the icons and the category names in the interface language. Icon names are not translated; when nothing is found in another language, a quiet note suggests searching in English. The full set loads separately and works offline. Choosing an icon or a colour applies at once and leaves the picker open.
- **Chips** for select, multi-select and status values are a small square of the option's colour and its name inside a hairline box, as tags in K-Calendar.
- **Items** have no colour. Ratings are five small stars, filled in `ink`. The star is drawn filled when set (it shows the state).
- **Blocks** are hairline boxes on `bg`; headings, text and dividers have no box. The drop line while dragging and the gap handle are `accent`.

Phones, sheets, safe areas, the 44 px tap targets, pressed states, the text size setting and iOS Dynamic Type, the zoom rules, the Back gesture closing the topmost layer, edge swipes and pull to sync behave as in K-Notes (its sections 9 and 10).

### Internationalisation

As in K-Notes: every string through vue-i18n with `frontend/src/locales/en.json` as the source and every language of `frontend/src/locales/index.ts` translated in the same change; `system` follows the device; plural categories per language; right-to-left best effort; languages loaded on demand and precached. As in K-Calendar, `backend/app/locales/` holds the texts written by the server (e-mail, push, the first dataset and page) in the same languages. Dates and numbers are formatted with `Intl` in the interface language, with the profile's 12 or 24-hour clock and week start.

### Accessibility

As in K-Notes: icon buttons have names, dialogs trap and restore focus, everything is reachable by keyboard, colour is never the only signal; `e2e/a11y.spec.ts` runs axe over the main screens in both themes (with `meta-viewport` off, as in K-Notes). Moving blocks has keyboard commands (7.2); reordering items without sorts is by pointer only, as in K-Notes.

## 13. REST API for tokens

A thin layer that builds ops and passes them to the merge service with the token's ID as device ID. GET needs `read`, the rest `write`.

- `GET /datasets`: the datasets (not templates) with their properties and options.
- `GET /datasets/{id}/items` with `done`, `starred`, `q`, `due_before`, `due_after`, `parent` and pagination.
- `POST /datasets/{id}/items` with `title`, `values` keyed by property name (option values by option name; missing options are created), `due` as a shortcut for the due property, `starred`, `notes` (plain text), `parent`.
- `GET`, `PATCH` and `DELETE /items/{id}` (DELETE moves to the trash).

Creating items over the storage quota is refused with `storage_full`. FastAPI's OpenAPI page documents the API at `/api/v1/docs`.

## 14. Performance

Designed for 10 000 items in a dataset and 50 000 per user. Rows in the list and table layouts are virtualised; a gallery or board renders cards only near the viewport. Filtering, sorting, grouping and calculating 10 000 items takes under 50 ms on a desktop; a dataset of that size opens and scrolls without visible stutter on a mid-range phone. Dexie indexes: items by `dataset_id`, `[dataset_id+position]`, `parent_id`, `dueDate`, `starred`. Blocks render their content only when on screen. A type conversion of 10 000 values bumps 10 000 rows; the pull window handles that in ten pages.

## 15. PWA

As in K-Notes section 10, with the service worker in `injectManifest` mode as in K-Calendar, because push needs custom code: precache the shell and all bundled assets, fall back to `index.html` for navigation, never cache `/api/` or `/captcha.html`; the manifest from `branding.json` with a fixed `id` and no `lang`; the first service worker claims the page that installed it; "Update available" with Reload, never reloading by itself; the iOS hint for adding to the Home Screen on the sign-in page and in the app; HTTPS required (localhost excepted); push and notification-click handlers that open the item.

## 16. Docker and release

As in K-Notes section 11: a multi-stage `Dockerfile`, non-root, one volume at `/data`, port 8000, a health check on `/api/v1/health`, `docker-compose.yml` as a working example with OIDC commented out, the developer commands in a `justfile`, and GitHub Actions for checks on every push and pull request, a multi-architecture image (`linux/amd64`, `linux/arm64`) at `ghcr.io/k-cermak/k-tasks` on a `v*` tag (version and `latest`), and a `dev` image on every push to the `dev` branch. MIT licence. `README.md` (what it is, screenshots, quick start, configuration, reverse proxy and HTTPS with the SSE and body-size notes, backup and restore, admin CLI, adding a translation, development) and `CONTRIBUTING.md`; release notes by hand on each GitHub release, in the form given in `CLAUDE.md`.

## 17. Testing

- **pytest**: every merge rule of K-Notes 5.4 and 5.5 for the new entities; values as separate fields; multi-select changes and their merging; coercion on write; every row of the conversion table and every derived change of 5.5, against `shared/fixtures/`; deterministic option IDs and colours; moving items with subtasks and value mapping; the layout rules of 5.6; conflict copies of items; the trash purge and blob cleanup; the reminder schedule with frozen time (late, missed, done and trashed items, idempotency, retries, a time zone change, daylight saving in Europe/Prague and America/New_York), with push and SMTP mocked; auth, captcha, OIDC and token flows as in K-Notes; user isolation for every endpoint (another user's data answers 404).
- **Vitest** with `fake-indexeddb`: the outbox, including multi-select change merging; applying pulled rows under pending ops; derived changes applied locally, against `shared/fixtures/`; the query functions (every filter operator, relative dates around a week start and a year end, sorts with done last, grouping with date buckets and multi-select, every calculation); the layout operations (drop targets, new column widths, emptied columns, ratio dragging); template definitions; search normalisation.
- **Playwright** on a desktop and a phone viewport against the built image: first-run setup with the Overview page; creating a dataset from a template and changing a property's type; a change in one browser context appearing in another; an offline edit that syncs after reconnecting; a concurrent offline edit of an item's title producing a conflict copy; multi-select tags added on two offline devices both kept; building a page by dragging blocks into columns and rows and dragging a column gap; moving an item between datasets with the confirmation; attaching an image and a file offline; Today and Upcoming; the swipe gestures; axe in both themes.
