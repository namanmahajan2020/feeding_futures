// App.jsx
import React, { Suspense, lazy, useState, useMemo, useEffect, useContext } from "react";
import { BrowserRouter as Router, Route, Routes, Navigate, useLocation } from "react-router-dom";

const AdminDashboard = lazy(() => import("./pages/AdminDashboard.jsx"));
const AdminLogin = lazy(() => import("./components/adminLogin.jsx"));
import Footer from "./components/AdminFooter.jsx";
import Sidebar from "./components/Sidebar.jsx";
import Header from "./components/Header.jsx";
const Donations = lazy(() => import("./pages/Donations.jsx"));
const Feedback = lazy(() => import("./pages/Feedback.jsx"));
const Users = lazy(() => import("./pages/Users.jsx"));
const Analytics = lazy(() => import("./pages/Analytics.jsx"));
import { AppContext } from "./components/AppContext.jsx";
import { useAdminSummary } from "./hooks";
import ScrollToTop from "./components/ScrollToTop.jsx";


// ✅ Protected Route Wrapper
function ProtectedRoute({ children }) {
  const { isLoggedIn } = useContext(AppContext);
  const role = localStorage.getItem("role") || sessionStorage.getItem("role");
  return isLoggedIn && role === "admin" ? children : <Navigate to="/login" replace />;
}


// ✅ App Layout
function AppLayout({ children }) {
  const location = useLocation();
  const isLoginPage = location.pathname === "/login";
  const { isDarkMode, isSidebarOpen } = useContext(AppContext);
  const layoutOffsetClass = !isLoginPage
    ? (isSidebarOpen ? "ml-16 md:ml-64" : "ml-16 md:ml-20")
    : "";

  return (
    <div
      className={`min-h-screen font-sans flex flex-col ${
        isDarkMode
          ? "bg-slate-800 text-slate-200"
          : "bg-gradient-to-t from-blue-100 via-green-100 to-indigo-100 text-slate-800"
      } transition-colors duration-300`}
    >
      {/* Only show layout if NOT login page */}
      {!isLoginPage && <Sidebar />}

      <div
        className={`flex flex-col flex-1 transition-all duration-300 ${layoutOffsetClass}`}
      >
        {!isLoginPage && <Header />}

        {/* Page Content */}
        <main
          id="admin-scroll-container"
          className={`flex-1 overflow-x-hidden overflow-y-auto ${
            isLoginPage ? "" : "p-1.5 pb-20 md:p-6"
          }`}
        >
          {children}
        </main>

        {/* Footer INSIDE main layout, not outside */}
        {!isLoginPage && <Footer />}
      </div>
    </div>
  );
}


// ✅ Main App
export default function App() {
  // Theme & Layout State
  const [isDarkMode, setIsDarkMode] = useState(() => localStorage.getItem("mode") !== "light");
  const [isSidebarOpen, setIsSidebarOpen] = useState(() => {
    if (typeof window === "undefined") return true;
    return window.innerWidth >= 768;
  });
  const [activePage, setActivePage] = useState("dashboard");

  // Login State
  const [isLoggedIn, setIsLoggedIn] = useState(() => localStorage.getItem("isLoggedIn") === "true" || sessionStorage.getItem("isLoggedIn") === "true");
  const { data, isLoading } = useAdminSummary(isLoggedIn);

  // Apply theme to body
  useEffect(() => {
    document.body.classList.toggle("dark", isDarkMode);
    localStorage.setItem("mode", isDarkMode ? "dark" : "light");
  }, [isDarkMode]);

  useEffect(() => {
    localStorage.setItem("isLoggedIn", isLoggedIn);
    sessionStorage.setItem("isLoggedIn", isLoggedIn);
  }, [isLoggedIn]);

  // Context provider value
  const providerValue = useMemo(
    () => ({
      isDarkMode,
      setIsDarkMode,
      isSidebarOpen,
      setIsSidebarOpen,
      activePage,
      setActivePage,
      isLoggedIn,
      setIsLoggedIn,
    }),
    [isDarkMode, isSidebarOpen, activePage, isLoggedIn]
  );

  return (
    <AppContext.Provider value={providerValue}>
      <Router>
         <ScrollToTop />
        <AppLayout>
          <Suspense fallback={<div className="p-8" role="status">Loading admin page…</div>}>
          <Routes>
            {/* Public Route */}
            <Route path="/login" element={<AdminLogin />} />

            {/* Protected Routes */}
            <Route
              path="/"
              element={
                <ProtectedRoute>
                  <AdminDashboard
                    data={data}
                    isLoading={isLoading}
                    isDarkMode={isDarkMode}
                  />
                </ProtectedRoute>
              }
            />
            <Route
              path="/dashboard"
              element={
                <ProtectedRoute>
                  <AdminDashboard
                    data={data}
                    isLoading={isLoading}
                    isDarkMode={isDarkMode}
                  />
                </ProtectedRoute>
              }
            />
            <Route
              path="/donations"
              element={
                <ProtectedRoute>
                  <Donations data={data} isLoading={isLoading} isDarkMode={isDarkMode} />
                </ProtectedRoute>
              }
            />
            <Route
              path="/feedback"
              element={
                <ProtectedRoute>
                  <Feedback data={data} isLoading={isLoading} isDarkMode={isDarkMode} />
                </ProtectedRoute>
              }
            />
            <Route
              path="/users"
              element={
                <ProtectedRoute>
                  <Users data={data} isLoading={isLoading} isDarkMode={isDarkMode} />
                </ProtectedRoute>
              }
            />
            <Route
              path="/analytics"
              element={
                <ProtectedRoute>
                  <Analytics />
                </ProtectedRoute>
              }
            />

            {/* Fallback Route */}
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
          </Suspense>
        </AppLayout>
      </Router>
    </AppContext.Provider>
  );
}
