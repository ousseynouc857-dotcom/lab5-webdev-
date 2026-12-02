import { useEffect, useState } from "react";
import EventForm from "./components/EventForm.jsx";
import { api } from "./api.js";
import AuthForm from "./components/AuthForm.jsx";
import AdminPanel from "./components/AdminPanel.jsx";

function App() {
  const [events, setEvents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [user, setUser] = useState(null);
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    let ignore = false; // Stretch 2: ignore stale answers

    async function load() {
      setLoading(true);
      setError("");
      try {
        const url = query
          ? `/api/events?q=${encodeURIComponent(query)}`
          : "/api/events";
        const res = await fetch(url);
        if (!res.ok) {
          throw new Error(`Server answered ${res.status}.`);
        }
        const data = await res.json();
        if (!ignore) {
          setEvents(data);
        }
      } catch (err) {
        if (!ignore) {
          setError(err.message);
        }
      } finally {
        if (!ignore) {
          setLoading(false);
        }
      }
    }
    load();

    return () => {
      ignore = true;
    };
  }, [query]);

  useEffect(() => {                  // already logged in? ask the server
    api("/api/auth/me")
      .then((me) => setUser(me))
      .catch(() => setUser(null))
      .finally(() => setChecking(false));
  }, []);

  function handleCreated(newEvent) {
    setEvents((prev) => [...prev, newEvent]);
  }

  // The server no longer knows us: forget the user on the page too.
  function handleUnauthorized() {
    setUser(null);
  }

  async function handleLogout() {
    setError("");
    try {
      await api("/api/auth/logout", { method: "POST" });
    } catch (err) {
      setError(err.message);
    }
    setUser(null);
  }

  async function handleDelete(id) {
    setError("");
    try {
      const res = await fetch(`/api/events/${id}`, { method: "DELETE" });
      if (res.status === 401) {
        handleUnauthorized();
        return;
      }
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error.message);
      }
      setEvents((prev) => prev.filter((event) => event.id !== id));
    } catch (err) {
      setError(err.message);
    }
  }

  // Stretch 1: "Going" toggle
  async function handleToggleGoing(event) {
    setError("");
    try {
      const res = await fetch(`/api/events/${event.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ going: !event.going }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error.message);
      }
      setEvents((prev) => prev.map((e) => (e.id === data.id ? data : e)));
    } catch (err) {
      setError(err.message);
    }
  }

  // Only a UI hint: the server still checks ownership on every DELETE.
  function canDelete(event) {
    if (!user) return false;
    return user.role === "admin" || event.ownerId === user.id;
  }

  return (
    <main>
      <h1>Campus Events</h1>

      {user && (
        <header>
          <span>{user.email} ({user.role})</span>
          <button onClick={handleLogout}>Log out</button>
        </header>
      )}
      {!checking && (user
        ? <EventForm onCreated={handleCreated} onUnauthorized={handleUnauthorized} />
        : <AuthForm onLogin={setUser} />)}

      {user?.role === "admin" && <AdminPanel />}

      <label className="search">
        Search
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="e.g. talk"
        />
      </label>

      {loading && <p>Loading events…</p>}
      {error && <p className="error">{error}</p>}
      {!loading && !error && events.length === 0 && <p>No events yet.</p>}

      <ul className="events">
        {events.map((event) => (
          <li key={event.id}>
            <span>
              <strong>{event.title}</strong>
              <br />
              <small>
                {event.date} · {event.place}
              </small>
            </span>
            <span className="actions">
              <button onClick={() => handleToggleGoing(event)}>
                {event.going ? "✓ Going" : "Going?"}
              </button>
              {canDelete(event) && (
                <button onClick={() => handleDelete(event.id)}>Delete</button>
              )}
            </span>
          </li>
        ))}
      </ul>
    </main>
  );
}

export default App;
