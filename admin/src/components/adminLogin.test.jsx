// @vitest-environment jsdom
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import AdminLogin from "./adminLogin.jsx";
import { AppContext } from "./AppContext.jsx";
import { api } from "../api.js";

const Location = () => <span data-testid="location">{useLocation().pathname}</span>;
const wrapper = ({ children }) => <AppContext.Provider value={{ setIsLoggedIn: vi.fn() }}><MemoryRouter initialEntries={["/login"]}><Location /><Routes><Route path="/login" element={children} /><Route path="/dashboard" element={<p>Admin dashboard</p>} /></Routes></MemoryRouter></AppContext.Provider>;
afterEach(() => { cleanup(); sessionStorage.clear(); localStorage.clear(); vi.restoreAllMocks(); });

describe("Admin login integration", () => {
  it("posts credentials to the configured backend client, stores the JWT and navigates to dashboard", async () => {
    const post = vi.spyOn(api, "post").mockResolvedValue({ data: { token: "admin-jwt" } });
    const { container } = render(<AdminLogin />, { wrapper });
    fireEvent.change(container.querySelector('input[name="email"]'), { target: { value: "admin@example.test" } });
    fireEvent.change(container.querySelector('input[name="password"]'), { target: { value: "secret-password" } });
    fireEvent.click(screen.getByRole("button", { name: /login/i }));
    await screen.findByText("Admin dashboard");
    expect(post).toHaveBeenCalledWith("/api/admin/login", { email: "admin@example.test", password: "secret-password" });
    expect(sessionStorage.getItem("authToken")).toBe("admin-jwt");
  });

  it("shows the backend credential error and does not store a session", async () => {
    vi.spyOn(api, "post").mockRejectedValue({ response: { status: 401, data: { message: "Invalid email or password" } } });
    const { container } = render(<AdminLogin />, { wrapper });
    fireEvent.change(container.querySelector('input[name="email"]'), { target: { value: "admin@example.test" } });
    fireEvent.change(container.querySelector('input[name="password"]'), { target: { value: "wrong" } });
    fireEvent.click(screen.getByRole("button", { name: /login/i }));
    expect(await screen.findByText("Invalid email or password")).toBeTruthy();
    expect(sessionStorage.getItem("authToken")).toBeNull();
  });
});
