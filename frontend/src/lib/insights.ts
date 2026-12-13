import { fieldLabel } from "@/lib/format";
import type { ProfileResult } from "@/types/api";

export type InsightTone = "info" | "warning" | "ok";

export interface Insight {
  id: string;
  title: string;
  text: string;
  tone: InsightTone;
  /** In-app link for the follow-up action */
  to?: string;
  action?: string;
}

/** General lifestyle guidance per condition keyword. Not medical advice; shown with a disclaimer. */
const LIFESTYLE_TIPS: { match: RegExp; tip: string }[] = [
  { match: /diabet|sugar/i, tip: "Check your blood sugar regularly and choose whole grains over refined rice and sweets." },
  { match: /hypertension|blood pressure|\bbp\b/i, tip: "Cut down on salt and pickles, and check your blood pressure at the same time each day." },
  { match: /heart|cardiac|angina/i, tip: "Take a gentle daily walk if your doctor allows it, and never skip heart medicines." },
  { match: /asthma|copd|breath/i, tip: "Keep your inhaler with you and avoid smoke and dust where you can." },
  { match: /thyroid/i, tip: "Take thyroid tablets on an empty stomach at the same time every morning." },
  { match: /arthritis|joint|knee/i, tip: "Light stretching and warm compresses can ease stiff joints in the morning." },
  { match: /kidney|renal/i, tip: "Ask your doctor how much water and salt is right for you, and avoid painkillers without advice." },
  { match: /cholesterol/i, tip: "Prefer steamed or grilled food over fried snacks, and add fibre like oats and dal." },
];

const GENERAL_TIP = "Stay hydrated, sleep 7 to 8 hours, and walk for 30 minutes on most days.";

export function lifestyleTips(conditions: string[]): string[] {
  const tips = new Set<string>();
  for (const condition of conditions) {
    for (const { match, tip } of LIFESTYLE_TIPS) if (match.test(condition)) tips.add(tip);
  }
  return tips.size ? [...tips].slice(0, 3) : [GENERAL_TIP];
}

/** Things to fix in the profile before an emergency, most important first. */
export function profileAlerts({ profile, aadhaar, emergencyContacts, profileCompletion }: ProfileResult): Insight[] {
  const alerts: Insight[] = [];
  if (emergencyContacts.length === 0) {
    alerts.push({
      id: "contacts",
      title: "No emergency contact",
      text: "Add a family member so hospitals can reach them in an emergency.",
      tone: "warning",
    });
  }
  if (!profile.bloodGroup || profile.bloodGroup === "unknown") {
    alerts.push({
      id: "blood",
      title: "Blood group missing",
      text: "Paramedics need your blood group before a transfusion.",
      tone: "warning",
    });
  }
  if (!aadhaar.isVerified) {
    alerts.push({
      id: "aadhaar",
      title: "Identity not verified",
      text: "Verify Aadhaar so hospitals can admit you faster.",
      tone: "warning",
      to: "/aadhaar",
      action: "Verify now",
    });
  }
  if (!profile.insuranceProvider && !profile.abhaNumber && !profile.pmjayId) {
    alerts.push({
      id: "insurance",
      title: "No insurance or ABHA ID",
      text: "Add your cover so the admission desk can process it.",
      tone: "info",
      to: "/insurance",
      action: "Add insurance",
    });
  }
  const others = profileCompletion.missingFields.filter(
    (f) => !["emergencyContacts", "bloodGroup", "aadhaarVerification"].includes(f),
  );
  if (others.length) {
    alerts.push({
      id: "missing",
      title: "Profile incomplete",
      text: `Still missing: ${others.map(fieldLabel).join(", ")}.`,
      tone: "info",
    });
  }
  return alerts;
}
