// Golden Vine Rewards: talks to netlify/functions/loyalty.ts. Every request
// needs the staff PIN, which is remembered on the studio iPad after signing in
// on the /rewards page.

const PIN_KEY = "gv-staff-pin";

export interface RewardTier {
  id: string;
  points: number;
  title: string;
  detail: string;
}

export interface HistoryEntry {
  at: string;
  type: "earn" | "redeem" | "adjust" | "transfer-in" | "transfer-out" | "join";
  points: number;
  amount?: number;
  note?: string;
}

export interface Member {
  email: string;
  name: string;
  points: number;
  lifetimePoints: number;
  joinedAt: string;
  lastVisitAt: string;
  history: HistoryEntry[];
  available: string[];
  next: RewardTier | null;
}

export function readStaffPin() {
  try {
    return window.localStorage.getItem(PIN_KEY) || "";
  } catch {
    return "";
  }
}

export function saveStaffPin(pin: string) {
  try {
    if (pin) window.localStorage.setItem(PIN_KEY, pin);
    else window.localStorage.removeItem(PIN_KEY);
  } catch {
    // Not remembered on this device; staff will need to sign in again.
  }
}

export class RewardsError extends Error {
  constructor(message: string, public status: number) {
    super(message);
  }
}

export async function rewardsRequest<T = Record<string, unknown>>(action: string, payload: Record<string, unknown> = {}, pin = readStaffPin()): Promise<T> {
  const response = await fetch("/.netlify/functions/loyalty", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...payload, action, pin }),
  });
  let data: Record<string, unknown> = {};
  try {
    data = await response.json();
  } catch {
    // Fall through to the status check.
  }
  if (!response.ok) throw new RewardsError(String(data.error || `Rewards request failed (${response.status})`), response.status);
  return data as T;
}

// Adds points after a consent form or purchase. Returns a short note for the
// studio copy, starting "POINTS NOT ADDED" when it fails.
export async function awardPoints(input: { email: string; name: string; amount: number; note: string }) {
  if (!readStaffPin()) return { ok: false as const, note: "POINTS NOT ADDED: this iPad isn't signed in to the /rewards page. Add them there." };
  try {
    const result = await rewardsRequest<{ member: Member; earned: number }>("award", input);
    const ready = result.member.available.length ? ` Reward available to use.` : "";
    return { ok: true as const, member: result.member, earned: result.earned, note: `${result.earned} points added. Balance ${result.member.points} points.${ready}` };
  } catch (error) {
    const message = error instanceof Error ? error.message : "unknown error";
    return { ok: false as const, note: `POINTS NOT ADDED (${message}). Add them on the /rewards page.` };
  }
}
