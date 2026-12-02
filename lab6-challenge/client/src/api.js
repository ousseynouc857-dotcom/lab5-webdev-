// The access token lives only in this variable (memory), never in localStorage.
// A reload loses it, and App gets a new one from /refresh (the refresh cookie survives).
let accessToken = null;

export function setAccessToken(token) {
  accessToken = token;
}

// Only ONE /refresh at a time. Refresh tokens are single-use (rotation), so two
// parallel calls (React StrictMode runs effects twice, or two 401s at once) would
// make the second one use an already-deleted token and log the user out.
let refreshing = null;

export function refresh() {
  if (!refreshing) {
    refreshing = fetch("/api/auth/refresh", { method: "POST" })
      .then(async (res) => {
        if (!res.ok) {
          accessToken = null;
          return false;
        }
        const data = await res.json();
        accessToken = data.token;
        return true;
      })
      .catch(() => false)
      .finally(() => { refreshing = null; });
  }
  return refreshing;
}

export async function api(path, { method = "GET", body } = {}, retry = true) {
  const headers = {};
  if (body) headers["Content-Type"] = "application/json";
  if (accessToken) headers.Authorization = `Bearer ${accessToken}`;

  const res = await fetch(path, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined
  });

  // Access token expired (or missing): refresh once, then retry the same request.
  // Not for /api/auth/* itself (a wrong password is also a 401).
  if (res.status === 401 && retry && !path.startsWith("/api/auth/")) {
    if (await refresh()) {
      return api(path, { method, body }, false);
    }
  }

  if (res.status === 204) return null;

  const data = await res.json();
  if (!res.ok) {
    const error = new Error(data.error?.message ?? "Request failed.");
    error.status = res.status;       // lets components react to 401
    error.details = data.error?.details;
    throw error;
  }
  return data;
}

// Login: store the access token, then ask who we are.
export async function login(email, password) {
  const { token } = await api("/api/auth/login", { method: "POST", body: { email, password } });
  setAccessToken(token);
  return api("/api/auth/me");
}

export async function logout() {
  await api("/api/auth/logout", { method: "POST" });
  setAccessToken(null);
}
