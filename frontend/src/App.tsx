import { lazy, Suspense } from "react";
import type { ReactNode } from "react";
import { BrowserRouter as Router, Routes, Route, Navigate } from "react-router-dom";
import { QueryClientProvider } from "@tanstack/react-query";
import { AuthProvider } from "./components/AuthProvider.tsx";
import { LocationProvider } from "./components/LocationProvider.tsx";
import { RequireAuth } from "./components/RequireAuth.tsx";
import { MobileOnly } from "./components/MobileOnly.tsx";
import { Spinner } from "./components/ui/spinner.tsx";
import { queryClient } from "./lib/queryClient.ts";

// Each page is its own chunk, so the first screen does not download the map library and every other page
const Signup = lazy(() => import("./pages/Signup.tsx"));
const Login = lazy(() => import("./pages/Login.tsx"));
const Otp = lazy(() => import("./pages/Otp.tsx"));
const AadhaarVerify = lazy(() => import("./pages/AadhaarVerify.tsx"));
const Home = lazy(() => import("./pages/Home.tsx"));
const Emergency = lazy(() => import("./pages/Emergency.tsx"));
const HospitalDetail = lazy(() => import("./pages/HospitalDetail.tsx"));
const Suggestion = lazy(() => import("./pages/Suggestion.tsx"));
const Profile = lazy(() => import("./pages/Profile.tsx"));
const MedicalCard = lazy(() => import("./pages/MedicalCard.tsx"));
const Settings = lazy(() => import("./pages/Settings.tsx"));
const AiAssistant = lazy(() => import("./pages/AiAssistant.tsx"));
const Insurance = lazy(() => import("./pages/Insurance.tsx"));
const Pharmacy = lazy(() => import("./pages/Pharmacy.tsx"));
const AmbulanceBooking = lazy(() => import("./pages/AmbulanceBooking.tsx"));
const BookingConfirm = lazy(() => import("./pages/BookingConfirm.tsx"));

const protect = (page: ReactNode) => <RequireAuth>{page}</RequireAuth>;

function PageFallback() {
  return (
    <div className="whole-container flex justify-center items-center">
      <Spinner className="size-12 text-brand" />
    </div>
  );
}

const App = () => (
  <MobileOnly>
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <LocationProvider>
          <Router>
            <Suspense fallback={<PageFallback />}>
              <Routes>
                <Route path="/signup" element={<Signup />} />
                <Route path="/login" element={<Login />} />
                <Route path="/otp" element={<Otp />} />
                <Route path="/aadhaar" element={protect(<AadhaarVerify />)} />
                <Route path="/home" element={protect(<Home />)} />
                <Route path="/hospital" element={protect(<Emergency />)} />
                <Route path="/hospital/:id" element={protect(<HospitalDetail />)} />
                <Route path="/suggestion" element={protect(<Suggestion />)} />
                <Route path="/profile" element={protect(<Profile />)} />
                <Route path="/medical-card" element={protect(<MedicalCard />)} />
                <Route path="/settings" element={protect(<Settings />)} />
                <Route path="/assistant" element={protect(<AiAssistant />)} />
                <Route path="/insurance" element={protect(<Insurance />)} />
                <Route path="/pharmacy" element={protect(<Pharmacy />)} />
                <Route path="/ambulance" element={protect(<AmbulanceBooking />)} />
                <Route path="/ambulance/confirm" element={protect(<BookingConfirm />)} />

                {/* Old addresses, kept so saved links still work */}
                <Route path="/AiAssistant" element={<Navigate to="/assistant" replace />} />
                <Route path="/AmbulanceBooking" element={<Navigate to="/ambulance" replace />} />

                <Route path="*" element={<Navigate to="/login" replace />} />
              </Routes>
            </Suspense>
          </Router>
        </LocationProvider>
      </AuthProvider>
    </QueryClientProvider>
  </MobileOnly>
);

export default App;
