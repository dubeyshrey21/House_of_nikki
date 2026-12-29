
import axios from "axios";

// VITE_API_BASE_URL should be set to the deployed API URL at build time.
// Localhost is intentionally a development-only fallback. In production,
// "/api" expects the frontend host/reverse proxy to route API requests.
const apiBaseURL =
  import.meta.env.VITE_API_BASE_URL ||
  (import.meta.env.DEV ? "http://localhost:5001/api" : "/api");

const api = axios.create({
  baseURL: apiBaseURL,
  headers: {
    "Content-Type": "application/json"
  },
  timeout: 15000
});

api.interceptors.request.use(
  (config) => {
    const token = sessionStorage.getItem("ems_token");

    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }

    return config;
  },
  (error) => Promise.reject(error)
);

api.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response?.status === 401) {
      sessionStorage.removeItem("ems_token");
      sessionStorage.removeItem("ems_user");

      if (window.location.pathname !== "/login") {
        window.location.href = "/login";
      }
    }

    return Promise.reject(error);
  }
);

export default api;
