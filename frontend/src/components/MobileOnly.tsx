import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { Smartphone } from "lucide-react";
import { useLocation } from "react-router-dom";
import { useAuth } from "@/lib/auth";

// Tablets and desktops. Landscape phones are wide but short, so they still get the app.
// The hospital staff dashboard (and the login that leads to it) also works on large screens.
const LARGE_SCREEN = "(min-width: 768px) and (min-height: 600px)";

/** The patient app is designed for phones only; larger screens get a notice instead. */
export function MobileOnly({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  const { user } = useAuth();
  const [isLarge, setIsLarge] = useState(() => window.matchMedia(LARGE_SCREEN).matches);

  useEffect(() => {
    const query = window.matchMedia(LARGE_SCREEN);
    const onChange = () => setIsLarge(query.matches);
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, []);

  const staffArea = pathname.startsWith("/staff") || user?.role === "hospital_staff" || pathname === "/login";
  if (!isLarge || staffArea) return <>{children}</>;

  return (
    <div className="min-h-dvh flex items-center justify-center p-6 bg-background">
      <div className="max-w-sm text-center flex flex-col items-center gap-4">
        <div className="w-20 h-20 rounded-full bg-brand-soft text-brand flex items-center justify-center">
          <Smartphone size={40} />
        </div>
        <h1 className="text-2xl font-semibold">Open MedShift360 on your phone</h1>
        <p className="text-muted-foreground">
          This app is designed for mobile screens only. Please open it on your phone, or make this
          window narrower (under 768px) to continue.
        </p>
      </div>
    </div>
  );
}
