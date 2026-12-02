# Lab 6 — Final Challenge: JWT + Refresh Tokens

## Design

- **Login** checks the password with bcrypt and returns `{ token }`: a JWT `{ sub, role }` signed with `JWT_SECRET` (from `.env`), valid **15 minutes** (`ACCESS_TOKEN_TTL` env var, default `"15m"`).
- Login also sets a `refreshToken` cookie: 32 random bytes (`crypto.randomBytes`), `httpOnly`, `sameSite: "lax"`, `path: "/api/auth"`, 7 days. The server keeps it in a `Map` (`token → { userId, expiresAt }`).
- **`POST /api/auth/refresh`** deletes the old refresh token first (**rotation**), then, if it was valid and not expired, issues a new access token **and** a new refresh cookie. Otherwise it returns `401` and clears the cookie.
- **Logout** removes the refresh token from the `Map` and clears the cookie (same `path`, or the browser keeps it).
- **`requireAuth`** reads `Authorization: Bearer <token>` and runs `jwt.verify`, which checks the signature and `exp`. `requireRole`, the ownership check and the event routes are unchanged.
- **React** keeps the access token in a module variable in `api.js` (memory, never `localStorage`, so an XSS script can't read it from storage). `api()` adds the header. On a `401` it calls `/refresh` **once** and retries. Only one `/refresh` runs at a time (a shared promise), because StrictMode runs the start-up effect twice and a rotated token can't be used twice. On start, `App` calls `/refresh`, then `/me`.
- The **Vite proxy** stays, so the refresh cookie travels same-origin: no CORS and no `credentials: "include"`.

## How I tested

- **curl** (from `server/`, server started with `ACCESS_TOKEN_TTL=5s`): login → `Set-Cookie: refreshToken=...; Path=/api/auth; HttpOnly; SameSite=Lax`. `/me` with the Bearer token → `200`. After 6 s, same token → `401`. `/refresh` with the jar → `200` and a new token. **Reusing the old refresh cookie → `401`** (rotation works). Logout → `204`, then `/refresh` → `401`.
- **`api()` retry logic**: I ran the real `client/src/api.js` in Node (with a small `fetch` wrapper that keeps the cookie). Login, wait past the expiry, then `api("/api/events", POST)` → the event is created (`401` → `/refresh` → retry `201`). Two `refresh()` calls at the same time → both `true` (only one request is sent). After `logout()`, adding an event → `401 Please log in.`
- **Expiry in the app**: server run with `ACCESS_TOKEN_TTL=20s`. Log in, wait 30 s, add an event. It works without logging in again: in the Network tab you see `POST /api/events` `401`, then `POST /api/auth/refresh` `200`, then `POST /api/events` `201`.
- **Reload**: still logged in (the refresh cookie gives a new token). **Logout**, then reload: login form, and in Application → Cookies the `refreshToken` cookie is gone.
- To set the short lifetime: `ACCESS_TOKEN_TTL=20s npm run dev` (macOS/Linux/Git Bash), or add `ACCESS_TOKEN_TTL=20s` to `.env`.
