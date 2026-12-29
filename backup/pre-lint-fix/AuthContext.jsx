
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState
} from "react";

import api from "../services/api";

const AuthContext = createContext(null);

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  const clearAuth = useCallback(() => {
    sessionStorage.removeItem("ems_token");
    sessionStorage.removeItem("ems_user");
    setUser(null);
  }, []);

  const logout = useCallback(async () => {
    const token = sessionStorage.getItem("ems_token");

    if (!token) {
      clearAuth();
      return;
    }

    try {
      await api.post("/auth/logout");
      clearAuth();

    } catch (error) {
      // A 401 means the server already considers
      // this session invalid.
      if (error.response?.status === 401) {
        clearAuth();
        return;
      }

      console.error("Logout failed:", error);

      throw new Error(
        error.response?.data?.message ||
        "Unable to logout. Please check your connection and try again."
      );
    }
  }, [clearAuth]);

  const login = async (email, password) => {
    const response = await api.post("/auth/login", {
      email,
      password
    });

    const token = response.data?.token;
    const loggedInUser = response.data?.user;

    if (!token || !loggedInUser) {
      throw new Error("Invalid login response from server.");
    }

    sessionStorage.setItem("ems_token", token);
    sessionStorage.setItem(
      "ems_user",
      JSON.stringify(loggedInUser)
    );

    setUser(loggedInUser);

    return loggedInUser;
  };

  const register = async (full_name, email, password) => {
    const response = await api.post("/auth/register", {
      full_name,
      email,
      password
    });

    return response.data;
  };

  useEffect(() => {
    const verifySession = async () => {
      const token = sessionStorage.getItem("ems_token");

      if (!token) {
        setLoading(false);
        return;
      }

      try {
        const response = await api.get("/auth/me");
        setUser(response.data.user);

      } catch {
        clearAuth();

      } finally {
        setLoading(false);
      }
    };

    verifySession();
  }, [clearAuth]);

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        login,
        register,
        logout,
        isAuthenticated: Boolean(user)
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);

  if (!context) {
    throw new Error(
      "useAuth must be used inside AuthProvider."
    );
  }

  return context;
};
