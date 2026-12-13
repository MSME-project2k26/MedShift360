import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Phone, Siren } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

const COUNTDOWN_SECONDS = 5;

/** Counts down, then opens the emergency screen. Mounted only while the dialog is open, so it restarts each time. */
function Countdown() {
  const navigate = useNavigate();
  const [left, setLeft] = useState(COUNTDOWN_SECONDS);

  useEffect(() => {
    if (left === 0) {
      navigate("/ambulance");
      return;
    }
    const timer = setTimeout(() => setLeft((s) => s - 1), 1000);
    return () => clearTimeout(timer);
  }, [left, navigate]);

  return (
    <>
      <div className="mx-auto mt-2 w-20 h-20 rounded-full bg-red-600 text-white flex items-center justify-center text-3xl font-semibold tabular-nums animate-pulse">
        {left}
      </div>
      <DialogFooter className="grid grid-cols-2 gap-2 sm:grid-cols-2">
        <DialogClose asChild>
          <Button variant="outline" className="h-11 rounded-xl">Cancel</Button>
        </DialogClose>
        <Button onClick={() => navigate("/ambulance")} className="h-11 rounded-xl bg-red-600 hover:bg-red-700 text-white">
          Open now
        </Button>
      </DialogFooter>
    </>
  );
}

export function SosDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[calc(100%-2rem)] rounded-2xl">
        <DialogHeader>
          <DialogTitle className="text-red-600 text-xl text-center flex items-center justify-center gap-2">
            <Siren size={22} /> Emergency help
          </DialogTitle>
          <DialogDescription className="text-center">
            Opening your emergency screen with the nearest hospital and your medical details.
          </DialogDescription>
        </DialogHeader>
        {open && <Countdown />}
        <a href="tel:108" className="text-center text-sm font-semibold text-red-600! flex items-center justify-center gap-1.5">
          <Phone size={15} /> Or call 108 for an ambulance now
        </a>
      </DialogContent>
    </Dialog>
  );
}
