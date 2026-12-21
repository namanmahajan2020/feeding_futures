// @vitest-environment jsdom
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import Header from "./Header.jsx";
import { AppContext } from "./AppContext.jsx";
import { api } from "../api.js";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("Admin profile image integration", () => {
  it("previews and uploads a selected image through the configured authenticated API client", async () => {
    Object.defineProperty(URL, "createObjectURL", { configurable: true, value: vi.fn(() => "blob:admin-photo-preview") });
    Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: vi.fn() });
    const get = vi.spyOn(api, "get").mockResolvedValue({ data: { imageUrl: "" } });
    const put = vi.spyOn(api, "put").mockResolvedValue({ data: { imageUrl: "https://images.example/admin.webp" } });
    render(<AppContext.Provider value={{ isDarkMode: false, setIsLoggedIn: vi.fn() }}><Header /></AppContext.Provider>);
    await vi.waitFor(() => expect(get).toHaveBeenCalledWith("/api/admin/profile"));
    fireEvent.click(screen.getByRole("button", { name: "Open profile details" }));
    const input = document.querySelector('input[type="file"]');
    const photo = new File([new Uint8Array([1, 2, 3])], "photo.webp", { type: "image/webp" });
    fireEvent.change(input, { target: { files: [photo] } });
    expect(await screen.findByAltText("Admin photo preview")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await vi.waitFor(() => expect(put).toHaveBeenCalledTimes(1));
    expect(put.mock.calls[0][0]).toBe("/api/admin/profile/image");
    expect(put.mock.calls[0][1]).toBeInstanceOf(FormData);
  });
});
