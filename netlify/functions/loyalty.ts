// Golden Vine Rewards: every change to points goes through here, and every
// request needs the staff PIN.
//
// Settings (Netlify → Project configuration → Environment variables):
//   STAFF_PIN   the PIN staff type on the /rewards page (at least 6 digits)
import { timingSafeEqual } from "node:crypto";
import { memberStore } from "../lib/loyalty-store";
import {
  LoyaltyError,
  REWARD_RULES,
  REWARD_TIERS,
  addMember,
  adjust,
  availableRewards,
  award,
  listMembers,
  nextReward,
  normaliseEmail,
  redeem,
  transfer,
  type Member,
} from "../lib/loyalty";

interface HandlerEvent {
  httpMethod: string;
  headers: Record<string, string | undefined>;
  body: string | null;
  isBase64Encoded?: boolean;
}

interface HandlerResponse {
  statusCode: number;
  headers?: Record<string, string>;
  body: string;
}

const ALLOWED_HOSTS = [
  /^(www\.)?goldenvinepiercing\.co\.uk$/,
  /^([a-z0-9-]+--)?goldenvine\.netlify\.app$/,
  /^localhost(:\d+)?$/,
];

const EMAIL_PATTERN = /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[^\s@<>()[\]\\,;:"]+$/;

function json(statusCode: number, body: Record<string, unknown>): HandlerResponse {
  return { statusCode, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" }, body: JSON.stringify(body) };
}

function hostAllowed(headers: HandlerEvent["headers"]) {
  const source = headers.origin || headers.referer || "";
  try {
    return ALLOWED_HOSTS.some((pattern) => pattern.test(new URL(source).host));
  } catch {
    return false;
  }
}

function pinMatches(given: string, expected: string) {
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

function view(member: Member) {
  return { ...member, available: availableRewards(member.points).map((tier) => tier.id), next: nextReward(member.points) };
}

function validEmail(value: unknown) {
  const email = normaliseEmail(String(value || ""));
  if (!EMAIL_PATTERN.test(email) || email.length > 254) throw new LoyaltyError("Please enter a valid email address");
  return email;
}

export const handler = async (event: HandlerEvent): Promise<HandlerResponse> => {
  if (event.httpMethod !== "POST") return json(405, { error: "Method not allowed" });
  if (!hostAllowed(event.headers)) return json(403, { error: "Not allowed" });

  const expected = process.env.STAFF_PIN?.trim();
  if (!expected || expected.length < 4) return json(503, { error: "Rewards are not set up yet: add STAFF_PIN in Netlify." });

  let payload: Record<string, unknown>;
  try {
    const raw = event.isBase64Encoded ? Buffer.from(event.body || "", "base64").toString("utf8") : event.body || "";
    payload = JSON.parse(raw);
  } catch {
    return json(400, { error: "Invalid request" });
  }

  if (!pinMatches(String(payload.pin || ""), expected)) {
    // Slow down guessing.
    await new Promise((resolve) => setTimeout(resolve, 1200));
    return json(401, { error: "Wrong PIN" });
  }

  try {
    const store = memberStore(event);
    switch (payload.action) {
      case "verify":
        return json(200, { ok: true, tiers: REWARD_TIERS, rules: REWARD_RULES });
      case "list": {
        const members = await listMembers(store);
        return json(200, { members: members.map(view), tiers: REWARD_TIERS, rules: REWARD_RULES });
      }
      case "get": {
        const member = await store.get(validEmail(payload.email));
        if (!member) return json(404, { error: "Member not found" });
        return json(200, { member: view(member) });
      }
      case "award": {
        const { member, earned } = await award(store, {
          email: validEmail(payload.email),
          name: String(payload.name || ""),
          amount: Number(payload.amount),
          note: String(payload.note || "").slice(0, 120),
        });
        return json(200, { member: view(member), earned });
      }
      case "add": {
        const { member, earned } = await addMember(store, {
          email: validEmail(payload.email),
          name: String(payload.name || ""),
          amount: Number(payload.amount || 0),
        });
        return json(200, { member: view(member), earned });
      }
      case "redeem": {
        const { member, tier } = await redeem(store, { email: validEmail(payload.email), tierId: String(payload.tierId || "") });
        return json(200, { member: view(member), tier });
      }
      case "adjust": {
        const { member } = await adjust(store, { email: validEmail(payload.email), points: Number(payload.points), note: String(payload.note || "") });
        return json(200, { member: view(member) });
      }
      case "transfer": {
        const { from, to } = await transfer(store, {
          from: validEmail(payload.from),
          to: validEmail(payload.to),
          points: Number(payload.points),
          toName: String(payload.toName || ""),
        });
        return json(200, { from: view(from), to: view(to) });
      }
      case "remove": {
        const email = validEmail(payload.email);
        await store.delete(email);
        return json(200, { ok: true });
      }
      default:
        return json(400, { error: "Unknown action" });
    }
  } catch (error) {
    if (error instanceof LoyaltyError) return json(400, { error: error.message });
    console.error("Rewards request failed", error);
    const detail = error instanceof Error ? error.message.slice(0, 200) : "";
    return json(500, { error: `Something went wrong with the rewards records${detail ? `: ${detail}` : ""}` });
  }
};
