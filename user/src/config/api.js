const configuredApiBase = import.meta.env?.VITE_API_BASE_URL;

export const API_BASE_URL = configuredApiBase === undefined
  ? "http://localhost:5000"
  : configuredApiBase.replace(/\/+$/, "");

export const ADMIN_APP_URL = import.meta.env?.VITE_API_ADMIN || "http://localhost:8081";
export const DELIVERY_APP_URL = import.meta.env?.VITE_API_DELIVERY || "http://localhost:8082";
