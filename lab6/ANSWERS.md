# Lab 6 — Answers

## Question 1 — Where does `compare` find the salt?

When I ran `playground/hash.js`, `a` and `b` were different even though the password was the same:

```text
$2b$12$EOfKK006aHT6PWuMDVsMDuZxR86X4NwoK.eWWobTnTHPmAU.5enWe
$2b$12$.8.Sd28rfTYVtCA6yy2a4.a2UH2gl0.pfRTr4LqsLlAgOALBgCfBC
true
false
```

That's because `bcrypt.hash` makes a new random salt every time. The salt is **stored inside the hash string**. The format is `$2b$` (algorithm version), `12$` (the cost: 2^12 rounds), then the next 22 characters are the salt, and the rest is the real hash. `compare` reads the version, cost and salt from the stored hash, hashes the typed password again with that same salt and cost, and checks that the two results match. That's why `"senegal2026"` gives `true` and `"Senegal2026"` (capital S) gives `false`.

## Question 2 — Forgetting `await`

Without `await`, logging in as the admin with a **wrong** password returned **`200 OK`** with the admin's data, so anyone could log in as the admin.

`bcrypt.compare(...)` is async: it returns a **Promise**, not `true`/`false`. Without `await`, the value I was testing in the `if` was that Promise object itself, not the result inside it. In JavaScript every object is truthy (only `false`, `0`, `""`, `null`, `undefined` and `NaN` are falsy), so the check always passed, whatever the password was.

## Question 3 — Why the same answer for "unknown email" and "wrong password"?

If the answers were different ("no such user" vs "wrong password"), an attacker could use the login form to find out which emails have an account (**user enumeration**). Then they could focus on those accounts with password guessing, or send them phishing. With one message, `Invalid email or password.`, the attacker learns nothing about which part was wrong.

## Question 4 — The `Set-Cookie` header

```text
Set-Cookie: connect.sid=s%3AKFvu2g4z...; Path=/; Expires=Wed, 02 Dec 2026 12:22:13 GMT; HttpOnly; SameSite=Lax
```

Attributes:

- `connect.sid=...`: the name and the value (the session ID, signed with `SESSION_SECRET`; the `s:` prefix means signed).
- `Path=/`: sent on every path of the site.
- `Expires=...`: one hour after login (from `maxAge: 1000 * 60 * 60`).
- `HttpOnly`
- `SameSite=Lax`
- (No `Secure`, because we set `secure: false` for `http://localhost`.)

**`HttpOnly`** blocks **XSS cookie theft**. JavaScript can't read the cookie (`document.cookie` doesn't show it), so if an attacker injects a script into the page, the script can't steal the session ID and send it to their own server.

**`SameSite=Lax`** blocks **CSRF** (cross-site request forgery). The browser doesn't send the cookie on requests that another site starts, like a hidden form on `evil.com` that POSTs to our `DELETE` or `POST /api/events`. With `Lax` it's only sent on same-site requests and on normal top-level links (GET).

## Question 5 — Save `server.js`, then call `/me`

After saving, `/me` with the jar returns **`401 Please log in.`**, even though the cookie is still in the jar.

`--watch` restarts the Node process. `express-session` keeps sessions in the default **MemoryStore**, which is just an object in the process memory, so the restart deletes all sessions. Our `users` array is also in memory, so Fatou doesn't exist anymore either. The browser still sends `connect.sid`, but the server doesn't recognise the ID.

In a real app you fix this by keeping the sessions (and the users) in a **persistent store** outside the Node process, for example Redis (`connect-redis`) or a database (`connect-pg-simple` for PostgreSQL), and the users in a database. Then a restart, or running several servers, doesn't log anyone out. (The express-session docs also say MemoryStore isn't meant for production.)

## Question 6 — Where does `ownerId` come from?

It comes from the **session**: `requireAuth` finds the logged-in user and puts it in `req.user`, and the route uses `ownerId: req.user.id`.

It must never come from `req.body`, because the client controls the body completely. Anyone can write any `ownerId` in it with curl or the DevTools, like Fatou did with `fake-event.json` (`"ownerId":"u1"`). She could create events in someone else's name, and with ownership-based delete she could mess with other people's data. The session cookie is signed by the server, so it's the only trustworthy source for "who is this".

Fatou's trick fails because of this line:

```js
ownerId: req.user.id,
```

The route builds the event field by field and never copies `body.ownerId`, so the server sent back `"ownerId":"u2"`.

## Question 7 — Order of `requireAuth` and `requireRole("admin")`

```js
app.get("/api/admin/users", requireAuth, requireRole("admin"), handler);
```

`requireAuth` must come **first**. It's the one that sets `req.user`, and `requireRole` reads `req.user.role`.

If I swap them, a request with no login reaches `requireRole` while `req.user` is `undefined`. Then `req.user.role` throws `TypeError: Cannot read properties of undefined (reading 'role')`, and Express answers **500** instead of a clean **401**. The order also makes sense: first "who are you?" (authentication, 401), then "are you allowed?" (authorization, 403).

## Question 8 — Why can't `requireRole` alone protect `DELETE`?

`requireRole` only looks at the **user**. It knows nothing about the **event** being deleted. The rule for `DELETE` is "the owner **or** an admin", and Fatou is a normal `student` who is allowed to delete *her own* events but not `e1`.

- `requireRole("admin")` alone would block Fatou from deleting her own events (too strict).
- Letting every student through would let her delete the admin's events (too loose).

The answer depends on the data: we have to load the event and compare `event.ownerId` with `req.user.id`, and that can only happen inside the route, after finding the event. `GET /api/admin/users` doesn't depend on any particular resource, so the role is enough there.

## Question 9 — Why not `credentials: true` with `origin: "*"`?

`*` means "any website can read my responses". With credentials, the response is personal data from the user's cookie session. If both were allowed, **any** site the user visits (`evil.com`) could call our API with the user's cookie and **read** the private answer, for example `/api/auth/me` or the admin's user list. That would make the same-origin policy useless. So the CORS spec says: with credentials, the server must name the **exact** origin it trusts (`http://localhost:5173`), and the browser refuses `*`.

## Question 10 — Why did the app need none of the three things?

Because with the Vite proxy, the browser only ever talks to **`http://localhost:5173`**. The page and the API (`/api/...`) are on the **same origin**, as far as the browser knows. Vite forwards the request to Express on port 3000 **server-to-server**, where CORS doesn't apply at all (CORS is a browser rule).

- Same origin means no CORS check, so no `cors()` middleware and no `Access-Control-Allow-*` headers are needed.
- `fetch` sends cookies to its own origin by default (`credentials: "same-origin"`), so there's no `credentials: "include"` on the client and no `credentials: true` on the server.
- Vite passes the `Cookie` header to Express and the `Set-Cookie` header back, so the cookie is stored for `localhost:5173`.

## Question 11 — Hiding is not protecting

As Fatou, in the Console:

```js
await fetch("/api/events/e1", { method: "DELETE" }).then((r) => r.status)   // 403
await fetch("/api/admin/users").then((r) => r.status)                       // 403
```

Both give **403 Forbidden**, and it's the **server** that refuses.

If I had forgotten the ownership check or `requireRole` on the server, hiding the buttons in React would have protected **nothing**. The React code runs in the user's browser, which the user controls completely. Fatou can call the API with the Console, curl, Postman, or by editing the JS in DevTools, without clicking any button. Without the server checks, the first line would return `204` and delete the admin's event, and the second would return `200` with every account. Hiding buttons is only for **user experience** (don't show actions that will fail). **Security** has to be enforced on the server, on every request.
