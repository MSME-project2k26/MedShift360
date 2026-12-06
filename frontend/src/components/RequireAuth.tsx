import type { ReactNode } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { useAuth } from "@/lib/auth";
import { Spinner } from "@/components/ui/spinner";

/**
 * Renders children only for a logged-in user; otherwise redirects to /login.
 * `area` keeps each role in its own part of the app: hospital staff go to the
 * dashboard, everyone else to the patient screens. "any" is open to both.
 */
export function RequireAuth({ children, area = "patient" }: { children: ReactNode; area?: "patient" | "staff" | "any" }) {
  const { user, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div className="whole-container flex justify-center items-center">
        <Spinner className="size-12 text-brand" />
      </div>
    );
  }
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />;

  const isStaff = user.role === "hospital_staff";
  if (area === "patient" && isStaff) return <Navigate to="/staff" replace />;
  if (area === "staff" && !isStaff) return <Navigate to="/home" replace />;
  return <>{children}</>;
}
