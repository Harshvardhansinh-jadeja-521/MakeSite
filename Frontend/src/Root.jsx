import { lazy, Suspense } from "react";
import App from "./App.jsx";

// The admin panel is only reachable at /admin521 and is loaded on demand,
// so its code never ships with the public studio.
const AdminPanel = lazy(() => import("./components/AdminPanel.jsx"));

export default function Root() {
  const isAdmin = window.location.pathname.replace(/\/+$/, "") === "/admin521";
  if (!isAdmin) return <App />;
  return (
    <Suspense fallback={null}>
      <AdminPanel />
    </Suspense>
  );
}
