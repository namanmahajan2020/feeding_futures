import { useEffect, useState } from "react";
import { api } from "./api.js";

export function useAdminPage(resource, page = 1, limit = 25) {
  const [result, setResult] = useState({ data: [], total: 0, loading: true, error: "" });
  useEffect(() => {
    const controller = new AbortController();
    setResult((prev) => ({ ...prev, loading: true, error: "" }));
    api.get(`/api/admin/${resource}`, { params: { page, limit }, signal: controller.signal })
      .then((response) => setResult({
        data: Array.isArray(response.data) ? response.data : [],
        total: Number(response.headers["x-total-count"]) || 0,
        loading: false,
        error: "",
      }))
      .catch((error) => {
        if (error.code === "ERR_CANCELED") return;
        setResult((prev) => ({ ...prev, loading: false, error: error.response?.data?.message || "Unable to load records. Please retry." }));
      });
    return () => controller.abort();
  }, [resource, page, limit]);
  return result;
}
