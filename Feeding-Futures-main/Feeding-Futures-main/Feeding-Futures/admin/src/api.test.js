import { expect, it } from "vitest";
import { adminAuthHeaders, clearAdminSession } from "./api.js";

function storage(initial = {}) {
  const values = new Map(Object.entries(initial));
  return { getItem: (key) => values.get(key) ?? null, removeItem: (key) => values.delete(key), values };
}

it("protected API request helper attaches the stored Admin token", () => {
  expect(adminAuthHeaders(storage({ authToken: "signed-admin-jwt" }))).toEqual({ Authorization: "Bearer signed-admin-jwt" });
});

it("logout clears session token and persisted Admin markers", () => {
  const session = storage({ authToken: "jwt", role: "admin", isLoggedIn: "true" });
  const local = storage({ role: "admin", isLoggedIn: "true" });
  clearAdminSession(session, local);
  expect(session.getItem("authToken")).toBeNull();
  expect(session.getItem("role")).toBeNull();
  expect(local.getItem("isLoggedIn")).toBeNull();
});
