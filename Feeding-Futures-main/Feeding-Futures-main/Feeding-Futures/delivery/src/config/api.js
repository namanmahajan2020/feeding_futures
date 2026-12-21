const configuredApiBase = import.meta.env?.VITE_API_BASE_URL;

export const API_BASE_URL = configuredApiBase === undefined
  ? "http://localhost:5000"
  : configuredApiBase.replace(/\/+$/, "");
