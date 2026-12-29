import api from "./services/api";
import "./ExperienceLayer.css";
import { useEffect, useState, useMemo, lazy, Suspense } from "react";
import {
  BrowserRouter,
  Routes,
  Route,
  Navigate,
  Link
} from "react-router-dom";

import { AuthProvider } from "./context/AuthContext";
import { useAuth } from "./context/useAuth";
const EmployeeDirectory = lazy(() => import("./pages/admin/EmployeeDirectory"));
const EmployeeProfile = lazy(() => import("./pages/admin/EmployeeProfile"));
const Departments = lazy(() => import("./pages/admin/Departments"));
const Designations = lazy(() => import("./pages/admin/Designations"));
const Branches = lazy(() => import("./pages/admin/Branches"));
const Documents = lazy(() => import("./pages/admin/Documents"));
const SessionHistory = lazy(() => import("./pages/SessionHistory"));
const Notifications = lazy(() => import("./pages/admin/Notifications"));
const CommunicationCentre = lazy(() => import("./pages/admin/CommunicationCentre"));
const SecurityAdmin = lazy(() => import("./pages/admin/SecurityAdmin"));
const UserApprovals = lazy(() => import("./pages/admin/UserApprovals"));
const DateTimeSettings = lazy(() => import("./pages/DateTimeSettings"));
import { DateTimeProvider } from "./context/DateTimeContext";
import { useDateTime } from "./context/useDateTime";

const navigation = [
  {
    title: "WORKSPACE",
    items: [
      { id: "overview", label: "Overview", icon: "◈" },
      { id: "employees", label: "Employee Directory", icon: "♙", adminOnly: true },
      { id: "myprofile", label: "My Profile", icon: "♙" },
      { id: "branches", label: "Branches", icon: "⌂" , adminOnly: true },
      { id: "departments", label: "Departments", icon: "▦" , adminOnly: true },
      { id: "designations", label: "Designations", icon: "▧" , adminOnly: true },
      { id: "documents", label: "Documents", icon: "▤" },
      { id: "notifications", label: "My Notifications", icon: "♢" },
      { id: "sessions", label: "Login & Sessions", icon: "◷" },
      { id: "datetime", label: "Date & Time Settings", icon: "◷" }
    ]
  },
  {
    title: "ADMINISTRATION",
    adminOnly: true,
    items: [
      { id: "approvals", label: "User Approvals", icon: "◎" },
      { id: "users", label: "User Management", icon: "♧" },
      { id: "roles", label: "Roles & Permissions", icon: "⚙" },
      { id: "audit", label: "Audit Logs", icon: "◷" },
      { id: "communications", label: "Communication Centre", icon: "✉" }
    ]
  }
];

const pageNames = {
  overview: "Overview",
  employees: "Employee Directory",
  myprofile: "My Profile",
  branches: "Branches",
  departments: "Departments",
  designations: "Designations",
  documents: "Documents",
  notifications: "My Notifications",
  communications: "Communication Centre",
  sessions: "Login & Sessions",
  datetime: "Date & Time Settings",
  approvals: "User Approvals",
  users: "User Management",
  roles: "Roles & Permissions",
  audit: "Audit Logs"
};

const descriptions = {
  overview: "A clear view of your organisation and its workspace.",
  employees: "Explore and manage employee records.",
  branches: "Manage office locations and branch information.",
  departments: "Organisation structure and departments.",
  designations: "Manage job titles and department mapping.",
  documents: "Employee document management.",
  notifications: "Organisation updates and messages.",
  communications: "Send important employee communications.",
  sessions: "Review your account's login and device history.",
  datetime: "Personalise your date, time and timezone preferences.",
  approvals: "Review employee registration requests.",
  users: "Manage organisation user accounts.",
  roles: "Control roles and access permissions.",
  audit: "Review important system activity."
};

function Brand({ compact = false }) {
  return (
    <div className={compact ? "brand brand-compact" : "brand"}>
      <img
        className="brand-mark"
        src="/house-of-nikki-logo-transparent.png"
        alt="House of Nikki Digital logo"
      />
      <div className="brand-copy">
        <h2>HOUSE OF NIKKI</h2>
        <span>{compact ? "DIGITAL" : "EMPLOYEE MANAGEMENT"}</span>
      </div>
    </div>
  );
}

function AuthVisual({ register = false }) {
  return (
    <section className="auth-visual">
      <Brand />

      <div className="visual-content">
        <span className="eyebrow">
          {register
            ? "YOUR WORKSPACE STARTS HERE"
            : "PEOPLE. PERFORMANCE. PROGRESS."}
        </span>

        <h1>
          {register
            ? "One organisation. One connected workforce."
            : "Better people management starts here."}
        </h1>

        <p>
          {register
            ? "Create your account and connect to your organisation's employee management workspace."
            : "A smarter workspace to manage your people, organisation and workforce operations."}
        </p>

        <div className="visual-stat">
          <div className="stat-line" />
          <span>Think Beyond. Build Better.</span>
        </div>
      </div>

      <div className="visual-footer">
        <span>HOUSE OF NIKKI DIGITAL</span>
        <span>© 2026</span>
      </div>
    </section>
  );
}

function Login() {
  const { login } = useAuth();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setLoading(true);

    try {
      await login(email.trim(), password);
    } catch (err) {
      setError(
        err.response?.data?.message ||
        err.message ||
        "Unable to sign in."
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="auth-page">
      <AuthVisual />

      <section className="auth-panel">
        <div className="auth-form-wrap">
          <div className="mobile-brand">
            <Brand compact />
          </div>

          <div className="form-heading">
            <span className="eyebrow">WELCOME BACK</span>
            <h2>Sign in to your workspace</h2>
            <p>Enter your credentials to access your account.</p>
          </div>

          <form onSubmit={handleSubmit}>
            <label htmlFor="email">Work email</label>
            <input
              id="email"
              type="email"
              placeholder="name@company.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="username"
              required
            />

            <label htmlFor="password">Password</label>
            <input
              id="password"
              type="password"
              placeholder="Enter your password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="current-password"
              required
            />
            <div className="auth-recovery-link">
              <Link to="/forgot-password">Forgot password?</Link>
            </div>

            {error && (
              <div className="form-error" role="alert">
                {error}
              </div>
            )}

            <button
              className="primary-button"
              type="submit"
              disabled={loading}
            >
              {loading ? "Signing in..." : "Sign in"}
              <span aria-hidden="true">→</span>
            </button>
          </form>



          <div className="auth-switch">
            Don't have an account?{" "}
            <Link to="/register">Create account</Link>
          </div>

          <div className="security-note">
            <span aria-hidden="true">✦</span>
            Secure access to your organisation's workspace
          </div>
        </div>

        <div className="auth-panel-footer">
          Think Beyond. Build Better.
        </div>
      </section>
    </main>
  );
}


function ForgotPassword() {
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setMessage("");
    setError("");
    setLoading(true);

    try {
      const response = await api.post("/auth/forgot-password", {
        email: email.trim()
      });

      setMessage(
        response.data?.message ||
        "If an active account exists for that email, a password reset link will be sent."
      );
    } catch (err) {
      setError(
        err.response?.data?.message ||
        "Unable to process your request right now. Please try again."
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="auth-page">
      <AuthVisual />
      <section className="auth-panel">
        <div className="auth-form-wrap">
          <div className="mobile-brand">
            <Brand compact />
          </div>

          <div className="form-heading">
            <span className="eyebrow">ACCOUNT RECOVERY</span>
            <h2>Forgot your password?</h2>
            <p>Enter your registered work email to receive a secure reset link.</p>
          </div>

          <form onSubmit={handleSubmit}>
            <label htmlFor="recovery-email">Work email</label>
            <input
              id="recovery-email"
              type="email"
              placeholder="name@company.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="email"
              maxLength={190}
              required
            />

            {error && <div className="form-error" role="alert">{error}</div>}
            {message && <div className="form-success" role="status">{message}</div>}

            <button className="primary-button" type="submit" disabled={loading}>
              {loading ? "Sending request..." : "Send reset link"}
              <span aria-hidden="true">→</span>
            </button>
          </form>

          <div className="auth-switch">
            Remember your password?{" "}
            <Link to="/login">Back to sign in</Link>
          </div>

          <div className="security-note">
            <span aria-hidden="true">✦</span>
            Reset links are time-limited and can only be used once.
          </div>
        </div>

        <div className="auth-panel-footer">
          Think Beyond. Build Better.
        </div>
      </section>
    </main>
  );
}

function ResetPassword() {
  const token = new URLSearchParams(window.location.search).get("token") || "";
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setMessage("");
    setError("");

    if (!token) {
      setError("This password reset link is invalid or has expired.");
      return;
    }

    if (password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }

    setLoading(true);

    try {
      const response = await api.post("/auth/reset-password", {
        token,
        password,
        confirmPassword
      });

      setMessage(
        response.data?.message ||
        "Your password has been reset successfully. Please sign in."
      );
      setPassword("");
      setConfirmPassword("");
    } catch (err) {
      setError(
        err.response?.data?.message ||
        "Unable to reset your password. Please request a new link."
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="auth-page">
      <AuthVisual />
      <section className="auth-panel">
        <div className="auth-form-wrap">
          <div className="mobile-brand">
            <Brand compact />
          </div>

          <div className="form-heading">
            <span className="eyebrow">SECURE ACCOUNT ACCESS</span>
            <h2>Set a new password</h2>
            <p>Choose a strong password for your House of Nikki account.</p>
          </div>

          {token ? (
            <form onSubmit={handleSubmit}>
              <label htmlFor="new-password">New password</label>
              <input
                id="new-password"
                type="password"
                placeholder="At least 12 characters"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="new-password"
                minLength={12}
                maxLength={128}
                required
              />

              <label htmlFor="confirm-new-password">Confirm new password</label>
              <input
                id="confirm-new-password"
                type="password"
                placeholder="Enter your new password again"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                autoComplete="new-password"
                minLength={12}
                maxLength={128}
                required
              />

              {error && <div className="form-error" role="alert">{error}</div>}
              {message && <div className="form-success" role="status">{message}</div>}

              {!message && (
                <button className="primary-button" type="submit" disabled={loading}>
                  {loading ? "Updating password..." : "Reset password"}
                  <span aria-hidden="true">→</span>
                </button>
              )}
            </form>
          ) : (
            <div className="form-error" role="alert">
              This password reset link is invalid or has expired. Please request a new link.
            </div>
          )}

          <div className="auth-switch">
            <Link to="/login">Back to sign in</Link>
          </div>

          <div className="security-note">
            <span aria-hidden="true">✦</span>
            Your password is securely encrypted.
          </div>
        </div>

        <div className="auth-panel-footer">
          Think Beyond. Build Better.
        </div>
      </section>
    </main>
  );
}

function Register() {
  const { register } = useAuth();

  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();

    setError("");
    setMessage("");
    setLoading(true);

    try {
      await register(fullName.trim(), email.trim(), password);

      setMessage(
        "Registration submitted. Your account is awaiting administrator approval."
      );

      setFullName("");
      setEmail("");
      setPassword("");
    } catch (err) {
      setError(
        err.response?.data?.message ||
        "Registration could not be completed."
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="auth-page">
      <AuthVisual register />

      <section className="auth-panel">
        <div className="auth-form-wrap">
          <div className="mobile-brand">
            <Brand compact />
          </div>

          <div className="form-heading">
            <span className="eyebrow">GET STARTED</span>
            <h2>Create your account</h2>
            <p>
              Your registration will be reviewed by an administrator.
            </p>
          </div>

          <form onSubmit={handleSubmit}>
            <label htmlFor="fullName">Full name</label>
            <input
              id="fullName"
              type="text"
              placeholder="Enter your full name"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              autoComplete="name"
              required
            />

            <label htmlFor="registerEmail">Work email</label>
            <input
              id="registerEmail"
              type="email"
              placeholder="name@company.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="email"
              required
            />

            <label htmlFor="registerPassword">Create password</label>
            <input
              id="registerPassword"
              type="password"
              placeholder="At least 8 characters"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="new-password"
              minLength={8}
              required
            />

            {error && (
              <div className="form-error" role="alert">
                {error}
              </div>
            )}

            {message && (
              <div className="form-success" role="status">
                {message}
              </div>
            )}

            <button
              className="primary-button"
              type="submit"
              disabled={loading}
            >
              {loading ? "Creating account..." : "Create account"}
              <span aria-hidden="true">→</span>
            </button>
          </form>

          <div className="auth-switch">
            Already registered?{" "}
            <Link to="/login">Sign in</Link>
          </div>
        </div>

        <div className="auth-panel-footer">
          Think Beyond. Build Better.
        </div>
      </section>
    </main>
  );
}

function ModuleLoadingState() {
  return (
    <div className="module-loading-state" role="status" aria-live="polite">
      <span className="module-loading-mark" aria-hidden="true" />
      <span>Preparing your workspace module...</span>
    </div>
  );
}

function Dashboard() {
  const { formatDateTime, now } = useDateTime();
  const { user, logout } = useAuth();
  const userId = user?.user_id || user?.id;

  const pageStorageKey = `hn-ems-active-page-${userId || "workspace"}`;
  const [activePage, setActivePage] = useState(() => {
    try {
      return localStorage.getItem(pageStorageKey) || "overview";
    } catch {
      return "overview";
    }
  });

  const [heroSlide, setHeroSlide] = useState(0);

  // hn-hero-keyboard-controls: accessible keyboard navigation
  useEffect(() => {
    const handleHeroKeyboard = (event) => {
      if (activePage !== "overview") return;
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;

      const target = event.target;
      if (
        target instanceof HTMLElement &&
        (target.isContentEditable || target.closest("input, textarea, select, [contenteditable='true']"))
      ) return;

      if (event.key === "ArrowRight") {
        event.preventDefault();
        setHeroSlide((current) => (current + 1) % 4);
      } else if (event.key === "ArrowLeft") {
        event.preventDefault();
        setHeroSlide((current) => (current + 3) % 4);
      } else if (event.key === "Home") {
        event.preventDefault();
        setHeroSlide(0);
      } else if (event.key === "End") {
        event.preventDefault();
        setHeroSlide(3);
      }
    };

    window.addEventListener("keydown", handleHeroKeyboard);
    return () => window.removeEventListener("keydown", handleHeroKeyboard);
  }, [activePage]);

  // Reset the automatic timer after every manual or keyboard slide change.
  useEffect(() => {
    if (activePage !== "overview") return;

    const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (reducedMotion) return undefined;

    const timer = window.setTimeout(() => {
      setHeroSlide(current => (current + 1) % 4);
    }, 5000);

    return () => window.clearTimeout(timer);
  }, [activePage, heroSlide]);

  useEffect(() => {
    try {
      localStorage.setItem(pageStorageKey, activePage);
    } catch (error) {
      console.warn("Unable to persist dashboard page:", error);
    }
  }, [pageStorageKey, activePage]);
  const [search, setSearch] = useState("");
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [commandPaletteIndex, setCommandPaletteIndex] = useState(0);
  const [profileOpen, setProfileOpen] = useState(false);
  const [logoutLoading, setLogoutLoading] = useState(false);
  const [logoutError, setLogoutError] = useState("");
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [pendingApprovals, setPendingApprovals] = useState(0);
  const [dashboardMetrics, setDashboardMetrics] = useState({
    employees: { value: null, status: "loading" },
    branches: { value: null, status: "loading" },
    departments: { value: null, status: "loading" },
    designations: { value: null, status: "loading" }
  });


  useEffect(() => {
    if (!userId) return;

    let active = true;
    let eventSource = null;
    let reconnectTimer = null;
    let reconnectAttempts = 0;

    const refreshUnread = async () => {
      try {
        const response = await api.get("/notifications?limit=1");
        if (active) {
          setUnreadNotifications(Number(response.data?.counts?.unread || 0));
        }
      } catch (error) {
        if (active) {
          console.warn("Unable to refresh notification count:", error);
        }
      }
    };

    const scheduleReconnect = () => {
      if (!active || reconnectTimer) return;

      const delay = Math.min(1000 * (2 ** reconnectAttempts), 30000);
      reconnectAttempts += 1;

      reconnectTimer = window.setTimeout(() => {
        reconnectTimer = null;
        connectStream();
      }, delay);
    };

    const connectStream = async () => {
      if (!active) return;

      try {
        const response = await api.post("/notifications/stream-ticket");
        if (!active) return;

        const ticket = response.data?.data?.ticket;
        if (!ticket) {
          throw new Error("Notification stream ticket missing.");
        }

        const baseUrl = api.defaults.baseURL.replace(/\/$/, "");
        const streamUrl = new URL(
          `${baseUrl}/notifications/stream`,
          window.location.origin
        );
        streamUrl.searchParams.set("ticket", ticket);

        const source = new EventSource(streamUrl.toString());
        eventSource = source;

        source.addEventListener("connected", () => {
          reconnectAttempts = 0;
        });

        source.addEventListener("notification.created", () => {
          refreshUnread();
        });

        source.addEventListener("session.expired", () => {
          source.close();
          if (eventSource === source) eventSource = null;
          window.location.assign("/login");
        });

        source.onerror = () => {
          source.close();
          if (eventSource === source) eventSource = null;
          scheduleReconnect();
        };
      } catch (error) {
        if (active) {
          console.warn("Notification stream connection failed:", error.message);
          scheduleReconnect();
        }
      }
    };

    refreshUnread();
    connectStream();

    const fallbackTimer = window.setInterval(refreshUnread, 60000);

    return () => {
      active = false;
      window.clearInterval(fallbackTimer);

      if (reconnectTimer) {
        window.clearTimeout(reconnectTimer);
      }

      if (eventSource) {
        eventSource.close();
        eventSource = null;
      }
    };
  }, [userId]);


  const role = user?.role_name || user?.role || "Employee";
  const isAdmin = role === "Administrator";

  // Independent, permission-aware organisation metrics.
  // A failed endpoint must never be represented as a genuine zero.
  useEffect(() => {
    if (!isAdmin) return undefined;

    let active = true;

    const loadMetric = async (key, request, extract) => {
      try {
        const response = await request();
        if (!active) return;

        const value = extract(response);
        if (!Number.isFinite(Number(value))) {
          throw new Error("Metric response was invalid.");
        }

        setDashboardMetrics(current => ({
          ...current,
          [key]: { value: Number(value), status: "ready" }
        }));
      } catch (error) {
        if (!active) return;

        setDashboardMetrics(current => ({
          ...current,
          [key]: { value: null, status: "unavailable" }
        }));

        console.warn(`Dashboard ${key} metric unavailable:`, error);
      }
    };

    const refreshMetrics = () => {
      setDashboardMetrics(current => {
        const next = { ...current };
        Object.keys(next).forEach(key => {
          if (next[key].status !== "ready") {
            next[key] = { ...next[key], status: "loading" };
          }
        });
        return next;
      });

      loadMetric(
        "employees",
        () => api.get("/employees?limit=1"),
        response => response.data?.pagination?.total
      );

      loadMetric(
        "branches",
        () => api.get("/branches"),
        response => response.data?.count
      );

      loadMetric(
        "departments",
        () => api.get("/departments"),
        response => response.data?.count
      );

      loadMetric(
        "designations",
        () => api.get("/designations"),
        response => response.data?.count
      );
    };

    refreshMetrics();

    const timer = window.setInterval(refreshMetrics, 60000);

    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [isAdmin]);

  const adminPages = [
    "employees", "branches", "departments", "designations",
    "approvals", "users", "roles", "audit", "communications"
  ];
  const displayedPage =
    !isAdmin && adminPages.includes(activePage) ? "overview" : activePage;

  useEffect(() => {
    if (!isAdmin) return undefined;

    let active = true;

    const refreshPendingApprovals = async () => {
      try {
        const response = await api.get("/admin/pending-employees");
        if (active) {
          setPendingApprovals(
            Array.isArray(response.data?.employees)
              ? response.data.employees.length
              : 0
          );
        }
      } catch (error) {
        console.warn("Unable to refresh pending approval count:", error);
      }
    };

    const handleApprovalUpdate = () => refreshPendingApprovals();

    refreshPendingApprovals();

    const timer = window.setInterval(refreshPendingApprovals, 30000);
    window.addEventListener("hn:approvals-updated", handleApprovalUpdate);

    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener("hn:approvals-updated", handleApprovalUpdate);
    };
  }, [isAdmin]);





  const visibleNavigation = navigation
    .filter(group => !group.adminOnly || isAdmin)
    .map(group => ({
      ...group,
      items: group.items.filter(item => !item.adminOnly || isAdmin)
    }))
    .filter(group => group.items.length > 0);

  const commandItems = useMemo(() => [
    { id: "overview", label: "Overview", icon: "◈", group: "WORKSPACE" },
    ...navigation
      .filter(group => !group.adminOnly || isAdmin)
      .flatMap(group => group.items
        .filter(item => !item.adminOnly || isAdmin)
        .map(item => ({ id: item.id, label: item.label, icon: item.icon, group: group.title })))
  ].filter((item, index, items) => items.findIndex(candidate => candidate.id === item.id) === index), [isAdmin]);

  const filteredCommandItems = useMemo(() => commandItems.filter(item =>
    `${item.label} ${item.group}`.toLowerCase().includes(search.trim().toLowerCase())
  ), [commandItems, search]);

  const selectPage = (page) => {
    setActivePage(page);
    setSearch("");
    setCommandPaletteOpen(false);
    setCommandPaletteIndex(0);
    setProfileOpen(false);
    setLogoutError("");
  };

  useEffect(() => {
    const handleWorkspaceShortcuts = (event) => {
      const isLauncherShortcut = (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k";
      if (isLauncherShortcut) {
        event.preventDefault();
        setCommandPaletteOpen(open => !open);
        setSearch("");
        setCommandPaletteIndex(0);
        return;
      }

      if (!commandPaletteOpen) return;
      if (event.key === "Escape") {
        event.preventDefault();
        setCommandPaletteOpen(false);
        setSearch("");
      } else if (event.key === "ArrowDown") {
        event.preventDefault();
        setCommandPaletteIndex(index => filteredCommandItems.length ? (index + 1) % filteredCommandItems.length : 0);
      } else if (event.key === "ArrowUp") {
        event.preventDefault();
        setCommandPaletteIndex(index => filteredCommandItems.length ? (index - 1 + filteredCommandItems.length) % filteredCommandItems.length : 0);
      } else if (event.key === "Enter" && filteredCommandItems.length) {
        event.preventDefault();
        const selected = filteredCommandItems[Math.min(commandPaletteIndex, filteredCommandItems.length - 1)];
        if (selected) {
          setActivePage(selected.id);
          setSearch("");
          setCommandPaletteOpen(false);
          setCommandPaletteIndex(0);
          setProfileOpen(false);
          setLogoutError("");
        }
      }
    };

    window.addEventListener("keydown", handleWorkspaceShortcuts);
    return () => window.removeEventListener("keydown", handleWorkspaceShortcuts);
  }, [commandPaletteOpen, commandPaletteIndex, filteredCommandItems]);

  const handleLogout = async () => {
    if (logoutLoading) return;

    setLogoutError("");
    setLogoutLoading(true);

    try {
      await logout();
    } catch (error) {
      setLogoutError(
        error.message || "Logout failed. Please try again."
      );
    } finally {
      setLogoutLoading(false);
    }
  };

  const initials = (user?.full_name || "U")
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join("");

  return (
    <main className="dashboard-page">
      <aside className="dashboard-sidebar">
        <Brand compact />

        <div className="workspace-label">
          <span className="workspace-dot" />
          HOUSE OF NIKKI DIGITAL
        </div>

        <nav className="sidebar-navigation" aria-label="Main navigation">
          {visibleNavigation.map((group) => (
            <div key={group.title}>
              <p className="nav-caption">{group.title}</p>

              {group.items.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className={
                    displayedPage === item.id ? "nav-active" : "nav-item"
                  }
                  onClick={() => selectPage(item.id)}
                  aria-current={displayedPage === item.id ? "page" : undefined}
                >
                  <span className="nav-icon" aria-hidden="true">
                    {item.icon}
                  </span>
                  <span className={`nav-item-label ${item.id === "communications" ? "nav-communication-centre" : ""}`}>{item.label}</span>
                  {item.id === "notifications" && unreadNotifications > 0 && (
                    <span className="notification-count-badge">
                      {unreadNotifications > 99 ? "99+" : unreadNotifications}
                    </span>
                  )}
                  {isAdmin && item.id === "approvals" && pendingApprovals > 0 && (
                    <span className="notification-count-badge" aria-label={`${pendingApprovals} pending approvals`}>
                      {pendingApprovals > 99 ? "99+" : pendingApprovals}
                    </span>
                  )}
                </button>
              ))}
            </div>
          ))}
        </nav>

        <div className="sidebar-bottom">
          <div className="sidebar-brand-tagline">
            Think Beyond. Build Better.
          </div>

          <div className="sidebar-user">
            <div className="avatar">{initials}</div>

            <div className="sidebar-user-info">
              <strong>{user?.full_name || "Workspace User"}</strong>
              <small>{role}</small>
            </div>
          </div>

          {logoutError && (
            <div className="form-error" role="alert">
              {logoutError}
            </div>
          )}

          <button
            className="logout-button"
            type="button"
            onClick={handleLogout}
            disabled={logoutLoading}
          >
            <span aria-hidden="true">↗</span>
            {logoutLoading ? "Signing out..." : "Sign out"}
          </button>
        </div>
      </aside>

      <section className="dashboard-main">
        <header className="dashboard-topbar">
          <div className="breadcrumb">
            <span>Workspace</span>
            <span className="breadcrumb-separator">/</span>
            <strong>{pageNames[displayedPage]}</strong>
          </div>

          <div className="topbar-actions">
            <div className="global-search">
              <span aria-hidden="true">⌕</span>
              <input
                type="search"
                placeholder="Search workspace..."
                value={search}
                onFocus={() => setCommandPaletteOpen(true)}
                onClick={() => setCommandPaletteOpen(true)}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setCommandPaletteOpen(true);
                }}
                onKeyDown={(event) => {
                  if (event.key === "Escape") {
                    setCommandPaletteOpen(false);
                    setSearch("");
                    event.currentTarget.blur();
                  }
                }}
                aria-label="Search workspace and navigate to a module"
                aria-haspopup="dialog"
                aria-expanded={commandPaletteOpen}
              />
              <kbd>⌘ K</kbd>
            </div>

            <button
              className="profile-button"
              type="button"
              onClick={() => setProfileOpen(!profileOpen)}
              aria-label="Toggle profile menu"
              aria-expanded={profileOpen}
            >
              <div className="avatar">{initials}</div>
              <span aria-hidden="true">⌄</span>
            </button>

            {profileOpen && (
              <div className="profile-dropdown">
                <strong>{user?.full_name || "Workspace User"}</strong>
                <small>{user?.email}</small>
                <small>{role}</small>

                <button
                  type="button"
                  onClick={handleLogout}
                  disabled={logoutLoading}
                >
                  {logoutLoading ? "Signing out..." : "Sign out"}
                </button>
              </div>
            )}
          </div>
        </header>

        <div className="dashboard-content">
          <div className="page-heading">
            <div>
              <span className="eyebrow">HOUSE OF NIKKI / EMS</span>
              <h1>
                {displayedPage === "overview"
                  ? `Welcome back, ${
                      user?.full_name?.split(" ")[0] || "there"
                    }.`
                  : pageNames[displayedPage]}
              </h1>
              <p>{descriptions[displayedPage]}</p>
            </div>

            <div className="page-date">
              <span>YOUR WORKSPACE</span>
              <strong>{formatDateTime(now)}</strong>
              <small>{role}</small>
            </div>
          </div>

          <div key={displayedPage} className="dashboard-page-view">
          <Suspense fallback={<ModuleLoadingState />}>
          {displayedPage === "overview" ? (
            <>
              <section className="overview-hero overview-hero-premium">
  <div className="overview-photo-carousel overview-photo-controlled" aria-label="Workplace photography">
    {[
      { src: "/office-slide-1.webp", alt: "Contemporary luxury office lounge" },
      { src: "/office-slide-2.webp", alt: "Elegant executive conference room" },
      { src: "/office-slide-3.webp", alt: "Bright modern executive workspace" },
      { src: "/office-slide-4.webp", alt: "Professional business team meeting" }
    ].map((photo, index) => (
      <img
        key={photo.src}
        className={`overview-photo-slide ${heroSlide === index ? "is-active" : ""}`}
        src={photo.src}
        alt={photo.alt}
        aria-hidden={heroSlide !== index}
        draggable={false}
        fetchPriority={index === 0 ? "high" : "auto"}
      />
    ))}
  </div>

  <div className="overview-photo-shade" />

  <div className="overview-premium-content">
    <div className="overview-premium-kicker">
      <span className="overview-premium-line" />
      HOUSE OF NIKKI DIGITAL
      <span className="overview-premium-separator">/</span>
      PEOPLE & CULTURE
    </div>

    <h2>
      {isAdmin
        ? "People are at the heart of better business."
        : "Everything you need for your workday."}
    </h2>

    <p>
      {isAdmin
        ? "A thoughtful workspace to manage people, support better decisions and build a stronger organisation."
        : "Your work, your documents and essential workplace information, all in one place."}
    </p>

    <div className="hero-actions">
      <button type="button" onClick={() => selectPage(isAdmin ? "employees" : "documents")}>
        {isAdmin ? "Explore Employee Directory" : "View My Documents"}
      </button>
      <button type="button" className="hero-secondary" onClick={() => selectPage(isAdmin ? "documents" : "notifications")}>
        {isAdmin ? "Manage Documents" : "View Notifications"}
      </button>
    </div>

    <div className="overview-premium-footer">
      <span>THINK BEYOND. BUILD BETTER.</span>
      <span className="overview-premium-footer-rule" />
      <span>HOUSE OF NIKKI DIGITAL</span>
    </div>
  </div>
</section>

<div className="overview-carousel-controls" aria-label="Photo controls">
  <span className="overview-carousel-label">WORKPLACE PHOTOGRAPHY</span>
  <div className="overview-carousel-control-group">
    <button type="button" aria-label="Previous photo"
      onClick={() => setHeroSlide(current => (current + 3) % 4)}>‹</button>
    {[0, 1, 2, 3].map(index => (
      <button key={index} type="button"
        className={`overview-carousel-dot ${heroSlide === index ? "active" : ""}`}
        aria-label={`Show photo ${index + 1}`}
        aria-current={heroSlide === index ? "true" : undefined}
        onClick={() => setHeroSlide(index)} />
    ))}
    <button type="button" aria-label="Next photo"
      onClick={() => setHeroSlide(current => (current + 1) % 4)}>›</button>
  </div>
  <span className="overview-carousel-number">0{heroSlide + 1} / 04</span>
</div>

              <div className="section-heading overview-section-heading">
                <div>
                  <h2>{isAdmin ? "Workspace management" : "Your workspace"}</h2>
                  <p>{isAdmin ? "Access the tools that keep your organisation moving." : "Quick access to your employee services."}</p>
                </div>
                <span className="live-status"><span /> WORKSPACE</span>
              </div>

              <div className={`overview-grid ${isAdmin ? "overview-grid-admin" : "overview-grid-employee"}`}>
                {isAdmin ? (
                  <>
                    {[
                      ["employees","♙","PEOPLE","Employee Directory","Manage employee records"],
                      ["branches","⌂","STRUCTURE","Branches","Manage office locations"],
                      ["departments","▦","STRUCTURE","Departments","Manage departments"],
                      ["designations","▧","STRUCTURE","Designations","Manage job titles"],
                      ["documents","▤","RECORDS","Employee Documents","Review employee documents"],
                      ["approvals","◎","ADMINISTRATION","User Approvals","Review registration requests"],
                      ["users","♙","ADMINISTRATION","User Management","Manage workspace accounts"],
                      ["roles","◇","SECURITY","Roles & Permissions","Manage access controls"],
                      ["audit","≡","SECURITY","Audit Logs","Review workspace activity"],
                      ["communications","✉","COMMUNICATION","Communication Centre","Send employee notifications"]
                    ].map(([page,icon,label,title,description]) => (
                      <button key={page} className="overview-card" type="button" onClick={() => selectPage(page)}>
                        <span className="overview-icon">{icon}</span>
                        <span className="overview-card-label">{label}</span>
                        <strong>{title}</strong>
                        <small>{description}</small>
                        <span className="card-arrow">↗</span>
                      </button>
                    ))}
                  </>
                ) : (
                  <>
                    {[
                      ["myprofile","♙","MY WORKSPACE","My Profile","View your employee information"],
                      ["documents","▤","MY RECORDS","My Documents","Access your documents"],
                      ["notifications","♧","UPDATES","My Notifications","View your latest updates"],
                      ["sessions","◷","ACCOUNT SECURITY","Login & Sessions","Review your login activity"],
                      ["datetime","◷","PREFERENCES","Date & Time Settings","Manage timezone and date format"]
                    ].map(([page,icon,label,title,description]) => (
                      <button key={page} className="overview-card" type="button" onClick={() => selectPage(page)}>
                        <span className="overview-icon">{icon}</span>
                        <span className="overview-card-label">{label}</span>
                        <strong>{title}</strong>
                        <small>{description}</small>
                        <span className="card-arrow">↗</span>
                      </button>
                    ))}
                  </>
                )}
              </div>


              {isAdmin && (
                <section className="dashboard-metrics" aria-label="Live organisation metrics">
                  <div className="dashboard-metrics-heading">
                    <div>
                      <span className="overview-section-kicker">LIVE ORGANISATION SNAPSHOT</span>
                      <h2>People & structure</h2>
                    </div>
                    <span className="dashboard-metrics-refresh">
                      <span className="dashboard-metrics-live-dot" />
                      AUTO REFRESH · 60 SEC
                    </span>
                  </div>

                  <div className="dashboard-metrics-grid">
                    {[
                      ["employees", "♙", "Total employees", "PEOPLE"],
                      ["branches", "⌂", "Branches", "LOCATIONS"],
                      ["departments", "▦", "Departments", "STRUCTURE"],
                      ["designations", "◇", "Designations", "ROLES"]
                    ].map(([key, icon, label, category]) => {
                      const metric = dashboardMetrics[key];

                      return (
                        <button
                          key={key}
                          type="button"
                          className="dashboard-metric-card"
                          onClick={() => selectPage(
                            key === "employees" ? "employees" :
                            key === "branches" ? "branches" :
                            key === "departments" ? "departments" : "designations"
                          )}
                          aria-label={`${label}: ${
                            metric.status === "ready" ? metric.value :
                            metric.status === "loading" ? "Loading" : "Unavailable"
                          }. Open ${label}.`}
                        >
                          <span className="dashboard-metric-top">
                            <span className="dashboard-metric-icon">{icon}</span>
                            <span className="dashboard-metric-category">{category}</span>
                          </span>
                          <span className="dashboard-metric-value" aria-live="polite">
                            {metric.status === "ready"
                              ? metric.value.toLocaleString("en-IN")
                              : metric.status === "loading" ? "—" : "N/A"}
                          </span>
                          <strong>{label}</strong>
                          <span className={`dashboard-metric-status ${metric.status}`}>
                            {metric.status === "ready" ? "LIVE DATA" :
                             metric.status === "loading" ? "LOADING" : "ACCESS UNAVAILABLE"}
                          </span>
                          <span className="dashboard-metric-arrow">↗</span>
                        </button>
                      );
                    })}
                  </div>
                </section>
              )}

              <section className="overview-pulse-section" aria-label="Workspace at a glance">
                <div className="section-heading overview-pulse-heading">
                  <div>
                    <span className="overview-section-kicker">A CLEARER VIEW OF THE WORKDAY</span>
                    <h2>{isAdmin ? "Your people operations, at a glance." : "Your workspace, in good order."}</h2>
                    <p>{isAdmin ? "Keep essential people processes moving with a clear view of the next actions." : "Your key information and workplace updates, together in one place."}</p>
                  </div>
                </div>

                <div className="overview-pulse-grid">
                  {isAdmin ? (
                    <>
                      <button type="button" className="overview-pulse-card overview-pulse-feature" onClick={() => selectPage("approvals")}>
                        <span className="overview-pulse-index">01 / ACTION REQUIRED</span>
                        <span className="overview-pulse-value">{pendingApprovals}</span>
                        <strong>Pending approvals</strong>
                        <small>{pendingApprovals === 1 ? "One request is waiting" : `${pendingApprovals} requests are waiting`} for your review.</small>
                        <span className="overview-pulse-link">Review requests <span>↗</span></span>
                      </button>
                      <button type="button" className="overview-pulse-card" onClick={() => selectPage("notifications")}>
                        <span className="overview-pulse-index">02 / WORKSPACE UPDATES</span>
                        <span className="overview-pulse-value">{unreadNotifications}</span>
                        <strong>Unread notifications</strong>
                        <small>Stay informed about important employee and workspace updates.</small>
                        <span className="overview-pulse-link">View notifications <span>↗</span></span>
                      </button>
                      <button type="button" className="overview-pulse-card overview-pulse-photo people" onClick={() => selectPage("employees")}>
                        <span className="overview-pulse-index">03 / PEOPLE</span>
                        <strong>Employee experience</strong>
                        <small>Keep employee information organised and accessible.</small>
                        <span className="overview-pulse-link">Open directory <span>↗</span></span>
                      </button>
                      <button type="button" className="overview-pulse-card overview-pulse-photo governance" onClick={() => selectPage("audit")}>
                        <span className="overview-pulse-index">04 / GOVERNANCE</span>
                        <strong>Accountability & access</strong>
                        <small>Review permissions and maintain visibility across workspace activity.</small>
                        <span className="overview-pulse-link">Review security <span>↗</span></span>
                      </button>
                    </>
                  ) : (
                    <>
                      <button type="button" className="overview-pulse-card overview-pulse-feature" onClick={() => selectPage("notifications")}>
                        <span className="overview-pulse-index">01 / WORKPLACE UPDATES</span>
                        <span className="overview-pulse-value">{unreadNotifications}</span>
                        <strong>Unread notifications</strong>
                        <small>See the latest updates and important messages from your organisation.</small>
                        <span className="overview-pulse-link">View updates <span>↗</span></span>
                      </button>
                      <button type="button" className="overview-pulse-card" onClick={() => selectPage("myprofile")}>
                        <span className="overview-pulse-index">02 / YOUR INFORMATION</span>
                        <strong>Employee profile</strong>
                        <small>Review your personal, professional and contact information.</small>
                        <span className="overview-pulse-link">Open my profile <span>↗</span></span>
                      </button>
                      <button type="button" className="overview-pulse-card overview-pulse-photo people" onClick={() => selectPage("documents")}>
                        <span className="overview-pulse-index">03 / YOUR RECORDS</span>
                        <strong>Documents & records</strong>
                        <small>Access your employment documents in one secure place.</small>
                        <span className="overview-pulse-link">View documents <span>↗</span></span>
                      </button>
                      <button type="button" className="overview-pulse-card overview-pulse-photo governance" onClick={() => selectPage("sessions")}>
                        <span className="overview-pulse-index">04 / ACCOUNT SECURITY</span>
                        <strong>Login & sessions</strong>
                        <small>Review your active sessions and recent account activity.</small>
                        <span className="overview-pulse-link">Review sessions <span>↗</span></span>
                      </button>
                    </>
                  )}
                </div>
              </section>
            </>
          ) : displayedPage === "myprofile" ? (
            <EmployeeProfile employeeId="me" onBack={() => selectPage("overview")} />
          ) : displayedPage === "employees" && isAdmin ? (
            <EmployeeDirectory />
          ) : displayedPage === "branches" && isAdmin ? (
            <Branches />
          ) : displayedPage === "departments" && isAdmin ? (
            <Departments />
          ) : displayedPage === "designations" && isAdmin ? (
            <Designations />
          ) : displayedPage === "documents" ? (
            <Documents />
          ) : displayedPage === "notifications" ? (
            <Notifications onUnreadChange={setUnreadNotifications} />
          ) : displayedPage === "communications" && isAdmin ? (
            <CommunicationCentre />
          ) : displayedPage === "sessions" ? (
            <SessionHistory />
          ) : displayedPage === "datetime" ? (
            <DateTimeSettings />
          ) : displayedPage === "approvals" && isAdmin ? (
            <UserApprovals />
          ) : displayedPage === "users" && isAdmin ? (
            <SecurityAdmin section="users" />
          ) : displayedPage === "roles" && isAdmin ? (
            <SecurityAdmin section="roles" />
          ) : displayedPage === "audit" && isAdmin ? (
            <SecurityAdmin section="audit" />
          ) : (
            <div className="module-placeholder">
              <div className="module-placeholder-icon">◈</div>
              <span className="eyebrow">WORKSPACE MODULE</span>
              <h2>{pageNames[displayedPage]}</h2>
              <p>
                This module's interface and backend integration will be
                developed next. No sample employee data is being displayed.
              </p>
              <button
                type="button"
                onClick={() => selectPage("overview")}
              >
                ← Back to overview
              </button>
            </div>
          )}
          </Suspense>
          </div>
        </div>

        {commandPaletteOpen && (
          <div
            className="hn-command-backdrop"
            onMouseDown={(event) => {
              if (event.target === event.currentTarget) {
                setCommandPaletteOpen(false);
                setSearch("");
              }
            }}
          >
            <section
              className="hn-command-dialog"
              role="dialog"
              aria-modal="true"
              aria-labelledby="hn-command-title"
              aria-describedby="hn-command-help"
            >
              <div className="hn-command-heading">
                <div>
                  <span className="eyebrow">HOUSE OF NIKKI / WORKSPACE</span>
                  <h2 id="hn-command-title">Where would you like to go?</h2>
                </div>
                <button
                  type="button"
                  className="hn-command-close"
                  onClick={() => {
                    setCommandPaletteOpen(false);
                    setSearch("");
                  }}
                  aria-label="Close workspace search"
                >×</button>
              </div>
              <div className="hn-command-searchline">
                <span aria-hidden="true">⌕</span>
                <input
                  autoFocus
                  type="search"
                  value={search}
                  onChange={(event) => {
                    setSearch(event.target.value);
                    setCommandPaletteIndex(0);
                  }}
                  placeholder="Search pages and workspace modules..."
                  aria-label="Filter workspace destinations"
                />
                <kbd>ESC</kbd>
              </div>
              <div className="hn-command-results" role="listbox" aria-label="Workspace destinations">
                {filteredCommandItems.length ? filteredCommandItems.map((item, index) => (
                  <button
                    type="button"
                    role="option"
                    aria-selected={index === commandPaletteIndex}
                    key={item.id}
                    className={`hn-command-result ${index === commandPaletteIndex ? "is-highlighted" : ""}`}
                    onMouseEnter={() => setCommandPaletteIndex(index)}
                    onClick={() => selectPage(item.id)}
                  >
                    <span className="hn-command-result-icon" aria-hidden="true">{item.icon}</span>
                    <span className="hn-command-result-copy">
                      <strong>{item.label}</strong>
                      <small>{item.group}</small>
                    </span>
                    <span className="hn-command-result-arrow" aria-hidden="true">↗</span>
                  </button>
                )) : (
                  <div className="hn-command-empty" role="status">
                    <strong>No matching workspace destination</strong>
                    <span>Try another module name or clear your search.</span>
                  </div>
                )}
              </div>
              <div className="hn-command-footer" id="hn-command-help">
                <span><kbd>↑</kbd><kbd>↓</kbd> Navigate</span>
                <span><kbd>↵</kbd> Open module</span>
                <span><kbd>ESC</kbd> Close</span>
              </div>
            </section>
          </div>
        )}

        <footer className="dashboard-footer">
          <span>© 2026 House of Nikki Digital</span>
          <span>Think Beyond. Build Better.</span>
        </footer>
      </section>
    </main>
  );
}

function AppRoutes() {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div className="loading-screen">
        <img
          src="/house-of-nikki-logo-transparent.png"
          alt="House of Nikki Digital"
        />
        <span>Loading your workspace...</span>
      </div>
    );
  }

  return (
    <Routes>
      <Route
        path="/"
        element={
          <Navigate
            to={user ? "/dashboard" : "/login"}
            replace
          />
        }
      />

      <Route
        path="/login"
        element={
          user ? <Navigate to="/dashboard" replace /> : <Login />
        }
      />

      <Route path="/forgot-password" element={<ForgotPassword />} />
      <Route path="/reset-password" element={<ResetPassword />} />

      <Route
        path="/register"
        element={
          user ? <Navigate to="/dashboard" replace /> : <Register />
        }
      />

      <Route
        path="/dashboard"
        element={
          user ? <Dashboard /> : <Navigate to="/login" replace />
        }
      />

      <Route
        path="*"
        element={<Navigate to="/" replace />}
      />
    </Routes>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <DateTimeProvider>
      <BrowserRouter>
        <AppRoutes />
      </BrowserRouter>
      </DateTimeProvider>
    </AuthProvider>
  );
}
