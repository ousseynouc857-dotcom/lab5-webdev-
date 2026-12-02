import express from "express";
import bcrypt from "bcryptjs";
import crypto from "node:crypto";
import jwt from "jsonwebtoken";
import cookieParser from "cookie-parser";

const app = express();
const PORT = 3000;

// ---- Data (in memory) ----
const users = [
  { id: "u1", email: "admin@events.dev", role: "admin",
    passwordHash: await bcrypt.hash("admin-pass-123", 12) }
];
let nextUserId = 2;

// Refresh tokens live on the server: token -> { userId, expiresAt }.
const refreshTokens = new Map();
const ACCESS_TOKEN_TTL = process.env.ACCESS_TOKEN_TTL ?? "15m";  // "20s" to test expiry
const REFRESH_TOKEN_MS = 1000 * 60 * 60 * 24 * 7;                // 7 days
const REFRESH_COOKIE = {
  httpOnly: true, sameSite: "lax", secure: false, path: "/api/auth"
};

const events = [
  { id: "e1", title: "Hackathon Kick-off", date: "2026-12-04", place: "Main Hall", ownerId: "u1", going: false },
  { id: "e2", title: "Football: CS vs EE", date: "2026-12-06", place: "Sports Field", ownerId: "u1", going: false },
  { id: "e3", title: "Career Talk: Working Remotely", date: "2026-12-10", place: "Room B12", ownerId: "u1", going: false }
];
let nextId = 4;

function sendError(res, status, code, message, details) {
  const error = { code, message };
  if (details) {
    error.details = details;
  }
  return res.status(status).json({ error });
}

// Never send passwordHash to the client.
function publicUser(user) {
  return { id: user.id, email: user.email, role: user.role };
}

function validateEvent(body) {
  const errors = {};

  if (typeof body.title !== "string" || body.title.trim() === "") {
    errors.title = "A title is required.";
  }
  if (typeof body.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(body.date)) {
    errors.date = "The date must look like 2026-12-31.";
  }
  if (typeof body.place !== "string" || body.place.trim() === "") {
    errors.place = "A place is required.";
  }

  return errors;
}

function signAccessToken(user) {
  return jwt.sign({ sub: user.id, role: user.role }, process.env.JWT_SECRET,
    { expiresIn: ACCESS_TOKEN_TTL });
}

// Creates a random refresh token, stores it, and sets it as a cookie.
function issueRefreshToken(res, user) {
  const token = crypto.randomBytes(32).toString("hex");
  refreshTokens.set(token, { userId: user.id, expiresAt: Date.now() + REFRESH_TOKEN_MS });
  res.cookie("refreshToken", token, { ...REFRESH_COOKIE, maxAge: REFRESH_TOKEN_MS });
}

// Reads "Authorization: Bearer <token>" and checks the JWT.
function requireAuth(req, res, next) {
  const header = req.get("Authorization") ?? "";
  const [scheme, token] = header.split(" ");
  if (scheme !== "Bearer" || !token) {
    return sendError(res, 401, "UNAUTHENTICATED", "Please log in.");
  }
  try {
    const payload = jwt.verify(token, process.env.JWT_SECRET);   // checks signature + exp
    const user = users.find((u) => u.id === payload.sub);
    if (!user) return sendError(res, 401, "UNAUTHENTICATED", "Please log in.");
    req.user = user;
    next();
  } catch {
    return sendError(res, 401, "UNAUTHENTICATED", "Please log in.");
  }
}

// Middleware factory: requireRole("admin") returns a middleware.
// Must run AFTER requireAuth, because it reads req.user.
function requireRole(role) {
  return (req, res, next) => {
    if (req.user.role !== role) {
      return sendError(res, 403, "FORBIDDEN", "You are not allowed to do this.");
    }
    next();
  };
}

// ---- Middleware ----
// No cors(): the Vite proxy keeps everything same-origin.
app.use(express.json());
app.use(cookieParser());

// ---- Routes ----

// ---- Auth ----
app.post("/api/auth/register", async (req, res) => {
  const { email, password } = req.body ?? {};

  if (typeof email !== "string" || !email.includes("@")
      || typeof password !== "string" || password.length < 8) {
    return sendError(res, 422, "VALIDATION_ERROR",
      "A valid email and a password of 8+ characters are required.");
  }
  if (users.some((u) => u.email === email)) {
    return sendError(res, 409, "EMAIL_TAKEN", "This email is already registered.");
  }

  const passwordHash = await bcrypt.hash(password, 12);
  const user = { id: `u${nextUserId++}`, email, passwordHash, role: "student" };
  users.push(user);
  res.status(201).json(publicUser(user));
});

app.post("/api/auth/login", async (req, res) => {
  const { email, password } = req.body ?? {};

  const user = users.find((u) => u.email === email);
  // Same answer for "unknown email" and "wrong password".
  const ok = user && typeof password === "string"
    && await bcrypt.compare(password, user.passwordHash);
  if (!ok) {
    return sendError(res, 401, "INVALID_CREDENTIALS", "Invalid email or password.");
  }

  issueRefreshToken(res, user);
  res.json({ token: signAccessToken(user) });
});

// Rotation: a valid refresh token gives a new access token AND a new refresh token.
app.post("/api/auth/refresh", (req, res) => {
  const old = req.cookies.refreshToken;
  const entry = old && refreshTokens.get(old);
  if (old) refreshTokens.delete(old);              // the old one stops working, always
  const user = entry && users.find((u) => u.id === entry.userId);

  if (!entry || entry.expiresAt < Date.now() || !user) {
    res.clearCookie("refreshToken", REFRESH_COOKIE);
    return sendError(res, 401, "UNAUTHENTICATED", "Please log in.");
  }

  issueRefreshToken(res, user);
  res.json({ token: signAccessToken(user) });
});

app.get("/api/auth/me", requireAuth, (req, res) => {
  res.json(publicUser(req.user));
});

app.post("/api/auth/logout", (req, res) => {
  refreshTokens.delete(req.cookies.refreshToken);
  res.clearCookie("refreshToken", REFRESH_COOKIE);
  res.status(204).end();
});

// ---- Events ----

// List events (public). Stretch 2: optional ?q= filters by title, ignoring case.
app.get("/api/events", (req, res) => {
  const q = typeof req.query.q === "string" ? req.query.q.trim().toLowerCase() : "";
  if (q === "") {
    return res.json(events);
  }
  return res.json(events.filter((event) => event.title.toLowerCase().includes(q)));
});

app.post("/api/events", requireAuth, (req, res) => {
  const body = req.body ?? {};
  const errors = validateEvent(body);

  if (Object.keys(errors).length > 0) {
    return sendError(
      res,
      422,
      "VALIDATION_ERROR",
      "Please correct the event.",
      errors,
    );
  }

  const event = {
    id: `e${nextId++}`,
    title: body.title.trim(),
    date: body.date,
    place: body.place.trim(),
    ownerId: req.user.id,   // from the verified token, never from req.body
    going: false,
  };
  events.push(event);

  return res.status(201).json(event);
});

app.delete("/api/events/:id", requireAuth, (req, res) => {
  const index = events.findIndex((event) => event.id === req.params.id);

  if (index === -1) {
    return sendError(
      res,
      404,
      "NOT_FOUND",
      `No event with id "${req.params.id}".`,
    );
  }

  const isOwner = events[index].ownerId === req.user.id;
  const isAdmin = req.user.role === "admin";
  if (!isOwner && !isAdmin) {
    return sendError(res, 403, "FORBIDDEN", "You are not allowed to do this.");
  }

  events.splice(index, 1);
  return res.status(204).end();
});

// Stretch 1 (Lab 5): "Going" toggle. Unchanged.
app.patch("/api/events/:id", (req, res) => {
  const event = events.find((e) => e.id === req.params.id);

  if (!event) {
    return sendError(
      res,
      404,
      "NOT_FOUND",
      `No event with id "${req.params.id}".`,
    );
  }

  const body = req.body ?? {};
  if (typeof body.going !== "boolean") {
    return sendError(res, 422, "VALIDATION_ERROR", "Please correct the event.", {
      going: "going must be true or false.",
    });
  }

  event.going = body.going;
  return res.json(event);
});

// ---- Admin ----
app.get("/api/admin/users", requireAuth, requireRole("admin"), (req, res) => {
  const list = users.map((u) => ({
    ...publicUser(u),
    eventCount: events.filter((e) => e.ownerId === u.id).length,
  }));
  res.json(list);
});

app.listen(PORT, () => console.log(`Events API on http://localhost:${PORT}`));
