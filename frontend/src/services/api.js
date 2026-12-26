const API_URL = (
  import.meta.env.VITE_API_URL || "https://krikbuzz-live-vb3q.onrender.com"
).replace(/\/$/, "");

function apiPath(path) {
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  return normalizedPath.startsWith("/api/") ? normalizedPath : `/api${normalizedPath}`;
}

export async function apiRequest(path, { auth = true, headers: initialHeaders, ...options } = {}) {
  const headers = new Headers(initialHeaders);
  if (options.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const token = auth ? sessionStorage.getItem("krikbuzz-token") : null;
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  const response = await fetch(`${API_URL}${apiPath(path)}`, { ...options, headers });
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    if (
      response.status === 401 &&
      auth &&
      !["/api/auth/login", "/api/auth/signup"].includes(apiPath(path))
    ) {
      window.dispatchEvent(new Event("krikbuzz:unauthorized"));
    }
    const error = new Error(data?.error?.message || "The request could not be completed");
    error.status = response.status;
    error.code = data?.error?.code;
    throw error;
  }
  return data;
}

export { API_URL };
