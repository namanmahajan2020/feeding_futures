import { useState, useEffect } from "react";
import axios from "axios";

const baseUrl = import.meta.env.VITE_API_URL || import.meta.env.VITE_API_BASE_URL || "http://localhost:5000";

export const useAdminSummary = (isLoggedIn) => {
  const [data, setData] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);
  useEffect(() => {
    if (!isLoggedIn) { setIsLoading(false); return undefined; }
    const controller = new AbortController();
    setIsLoading(true);
    axios.get(`${baseUrl}/api/admin/summary`, { signal: controller.signal })
      .then((response) => setData(response.data))
      .catch((err) => { if (err.code !== "ERR_CANCELED") setError("Failed to fetch admin dashboard summary."); })
      .finally(() => { if (!controller.signal.aborted) setIsLoading(false); });
    return () => controller.abort();
  }, [isLoggedIn]);
  return { data, isLoading, error };
};

export const useDataFetcher = (isLoggedIn) => {
  const [data, setData] = useState({ donations: [], feedback: [], users: [] });
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    const fetchData = async () => {
      if (!isLoggedIn) { setIsLoading(false); return; }
      setIsLoading(true);
      setError(null);

      try {
        const [donationsRes, feedbackRes, usersRes] = await Promise.all([
          axios.get(`${baseUrl}/api/admin/donations`, { params: { limit: 500 } }),
          axios.get(`${baseUrl}/api/admin/feedback`, { params: { limit: 500 } }),
          axios.get(`${baseUrl}/api/admin/users`, { params: { limit: 500 } }),
        ]);

        setData({
          donations: donationsRes.data || [],
          feedback: feedbackRes.data || [],
          users: usersRes.data || [],
        });
      } catch (err) {
        console.error("Error fetching admin data:", err);
        setError("Failed to fetch admin data from server.");
      } finally {
        setIsLoading(false);
      }
    };

    fetchData();
  }, [isLoggedIn]);

  return { data, isLoading, error };
};
