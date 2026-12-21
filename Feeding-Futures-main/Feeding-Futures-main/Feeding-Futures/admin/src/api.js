import axios from "axios";

export const api = axios.create({
  baseURL: import.meta.env?.VITE_API_URL || import.meta.env?.VITE_API_BASE_URL || "http://localhost:5000",
  timeout: 15000,
});

api.interceptors.request.use((config) => {
  Object.assign(config.headers, adminAuthHeaders());
  return config;
});

api.interceptors.response.use((response) => response, (error) => {
  if (error.response?.status === 401 && window.location.pathname !== "/login") {
    clearAdminSession();
    window.location.assign("/login");
  }
  return Promise.reject(error);
});

export function adminAuthHeaders(storage = sessionStorage) {
  const token = storage.getItem("authToken");
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export function clearAdminSession(session = sessionStorage, local = localStorage) {
  session.removeItem("authToken");
  session.removeItem("role");
  session.removeItem("isLoggedIn");
  local.removeItem("role");
  local.removeItem("isLoggedIn");
}
