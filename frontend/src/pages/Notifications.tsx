import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Bell } from "lucide-react";
import { Spinner } from "@/components/ui/spinner";
import { BottomNav } from "@/components/BottomNav";
import { PageHeader } from "@/components/care";
import { api, errorMessage } from "@/lib/api";
import { useLiveEvent } from "@/lib/realtime";
import { timeAgo } from "@/lib/format";
import { useAuth } from "@/lib/auth";
import { cn } from "@/lib/utils";
import type { AppNotification } from "@/types/api";

/** Where tapping a notification goes */
function linkFor(n: AppNotification, isStaff: boolean) {
  if (isStaff) return "/staff";
  if (n.data.emergencyId) return `/emergency/${n.data.emergencyId}`;
  if (n.data.bookingId) return `/bookings/${n.data.bookingId}`;
  return null;
}

const Notifications: React.FC = () => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [items, setItems] = useState<AppNotification[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    api
      .notifications()
      .then((r) => {
        setItems(r.notifications);
        // Opening the list marks everything as read
        if (r.unreadCount) void api.markNotificationsRead().catch(() => undefined);
      })
      .catch((err) => setError(errorMessage(err)));
  }, []);

  useLiveEvent("notification", (n) => setItems((current) => (current ? [n, ...current] : [n])));

  const isStaff = user?.role === "hospital_staff";

  return (
    <div className="whole-container pb-28!">
      <PageHeader title="Notifications" />
      <div className="mt-5 flex flex-col gap-2">
        {items === null && !error && (
          <div className="py-10 flex justify-center">
            <Spinner className="size-10 text-brand" />
          </div>
        )}
        {error && <p className="form-error">{error}</p>}
        {items?.length === 0 && (
          <div className="py-12 text-center text-muted-foreground">
            <Bell className="mx-auto mb-2" />
            <p className="text-sm">No notifications yet. Updates on your bookings and emergencies appear here.</p>
          </div>
        )}
        {items?.map((n) => {
          const to = linkFor(n, isStaff);
          return (
            <button
              key={n.id}
              type="button"
              disabled={!to}
              onClick={() => to && navigate(to)}
              className={cn("text-left rounded-2xl border p-4 cursor-pointer disabled:cursor-default", n.readAt ? "bg-card border-border" : "bg-brand-soft border-brand/30")}
            >
              <div className="flex justify-between gap-2">
                <p className="font-semibold text-sm">{n.title}</p>
                <span className="text-xs text-muted-foreground shrink-0">{timeAgo(n.createdAt)}</span>
              </div>
              <p className="text-sm text-muted-foreground mt-0.5">{n.body}</p>
            </button>
          );
        })}
      </div>
      {!isStaff && <BottomNav />}
    </div>
  );
};

export default Notifications;
