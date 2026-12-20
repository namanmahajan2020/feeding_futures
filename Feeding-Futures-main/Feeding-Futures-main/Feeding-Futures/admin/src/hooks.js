import { useState, useEffect } from "react";
import axios from "axios";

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
        const baseUrl =
          import.meta.env.VITE_API_URL ||
          import.meta.env.VITE_API_BASE_URL ||
          "http://localhost:5000";

        const [donationsRes, feedbackRes, usersRes] = await Promise.all([
          axios.get(`${baseUrl}/api/admin/donations`),
          axios.get(`${baseUrl}/api/admin/feedback`),
          axios.get(`${baseUrl}/api/admin/users`),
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
