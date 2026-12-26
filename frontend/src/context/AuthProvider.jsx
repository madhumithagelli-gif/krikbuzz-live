import { useCallback, useEffect, useMemo, useState } from "react";
import AuthContext from "./AuthContext";
import { apiRequest } from "../services/api";

const TOKEN_KEY = "krikbuzz-token";

export function AuthProvider({ children }) {
  const [token, setToken] = useState(() => sessionStorage.getItem(TOKEN_KEY));
  const [user, setUser] = useState(null);
  const [isLoading, setIsLoading] = useState(() => Boolean(sessionStorage.getItem(TOKEN_KEY)));
  const [authError, setAuthError] = useState("");

  const clearSession = useCallback(() => {
    sessionStorage.removeItem(TOKEN_KEY);
    setToken(null);
    setUser(null);
    setIsLoading(false);
    setAuthError("");
  }, []);

  const logout = useCallback(async () => {
    const storedToken = sessionStorage.getItem(TOKEN_KEY);
    clearSession();
    if (!storedToken) return;

    try {
      await apiRequest("/auth/logout", {
        method: "POST",
        auth: false,
        headers: { Authorization: `Bearer ${storedToken}` },
      });
    } catch (error) {
      if (error.status !== 401) throw error;
    }
  }, [clearSession]);

  useEffect(() => {
    const handleUnauthorized = () => clearSession();
    window.addEventListener("krikbuzz:unauthorized", handleUnauthorized);

    const storedToken = sessionStorage.getItem(TOKEN_KEY);
    if (!storedToken) {
      return () => window.removeEventListener("krikbuzz:unauthorized", handleUnauthorized);
    }

    apiRequest("/auth/me")
      .then(({ user: currentUser }) => setUser(currentUser))
      .catch((error) => {
        if (error.status === 401) {
          clearSession();
        } else {
          setAuthError("Could not restore your session. Check your connection and refresh to retry.");
        }
      })
      .finally(() => setIsLoading(false));

    return () => window.removeEventListener("krikbuzz:unauthorized", handleUnauthorized);
  }, [clearSession]);

  const saveSession = useCallback((session) => {
    sessionStorage.setItem(TOKEN_KEY, session.token);
    setToken(session.token);
    setUser(session.user);
    setIsLoading(false);
    setAuthError("");
  }, []);

  const login = useCallback(async (credentials) => {
    const session = await apiRequest("/auth/login", {
      method: "POST",
      auth: false,
      body: JSON.stringify(credentials),
    });
    saveSession(session);
    return session.user;
  }, [saveSession]);

  const signup = useCallback(async (details) => {
    const session = await apiRequest("/auth/signup", {
      method: "POST",
      auth: false,
      body: JSON.stringify(details),
    });
    saveSession(session);
    return session.user;
  }, [saveSession]);

  const value = useMemo(
    () => ({
      token,
      user,
      isAuthenticated: Boolean(token && user),
      isLoading,
      authError,
      login,
      signup,
      logout,
    }),
    [token, user, isLoading, authError, login, signup, logout],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
