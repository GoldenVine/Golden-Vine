// Golden Vine Rewards: the shared rules and the member records.
//
// Members are kept in Netlify Blobs (store "loyalty"), one record per email
// address. Only clients who tick the opt-in box on the consent form (or on a
// "Purchase only" entry) are ever stored.
//
// To change the rewards, edit REWARD_TIERS below. Points are 1 per £1 spent.

export interface RewardTier {
  id: string;
  points: number;
  title: string;
  detail: string;
}

export const REWARD_TIERS: RewardTier[] = [
  { id: "shorter-bar", points: 150, title: "Free shorter bar", detail: "A free titanium shorter (downsize) bar." },
  { id: "30-off", points: 300, title: "£30 off", detail: "£30 off anything in the studio." },
  { id: "gold-15", points: 600, title: "15% off a gold piece", detail: "15% off one gold piece, up to £90 off." },
  { id: "gold-30", points: 1000, title: "30% off a gold piece", detail: "30% off one gold piece, up to £200 off." },
];

export const REWARD_RULES = "Rewards can't be used on SALE items. Gold rewards apply to one gold piece.";

// Members who haven't visited for this long are deleted (see the privacy notice).
export const INACTIVE_DAYS = 730;

export type HistoryType = "earn" | "redeem" | "adjust" | "transfer-in" | "transfer-out" | "join";

export interface HistoryEntry {
  at: string;
  type: HistoryType;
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
}

export interface MemberStore {
  get(key: string): Promise<Member | null>;
  set(key: string, member: Member): Promise<void>;
  delete(key: string): Promise<void>;
  list(): Promise<string[]>;
}

export function normaliseEmail(email: string) {
  return email.trim().toLowerCase();
}

export function cleanName(name: string) {
  return name.replace(/[\r\n<>"]/g, "").trim().slice(0, 120);
}

export function availableRewards(points: number) {
  return REWARD_TIERS.filter((tier) => points >= tier.points);
}

export function nextReward(points: number) {
  return REWARD_TIERS.find((tier) => points < tier.points) || null;
}

function now() {
  return new Date().toISOString();
}

function newMember(email: string, name: string): Member {
  const at = now();
  return { email, name, points: 0, lifetimePoints: 0, joinedAt: at, lastVisitAt: at, history: [{ at, type: "join", points: 0 }] };
}

function addHistory(member: Member, entry: Omit<HistoryEntry, "at">) {
  member.history.unshift({ at: now(), ...entry });
  member.history = member.history.slice(0, 200);
}

export function isInactive(member: Member, today = new Date()) {
  const last = new Date(member.lastVisitAt).getTime();
  return Number.isFinite(last) && today.getTime() - last > INACTIVE_DAYS * 24 * 60 * 60 * 1000;
}

export class LoyaltyError extends Error {}

// Adds points for money spent (1 point per whole £1). Creates the member if new.
export async function award(store: MemberStore, input: { email: string; name: string; amount: number; note?: string }) {
  const key = normaliseEmail(input.email);
  const amount = Math.floor(Number(input.amount));
  if (!Number.isFinite(amount) || amount < 0 || amount > 20000) throw new LoyaltyError("Invalid amount");
  const member = (await store.get(key)) || newMember(key, cleanName(input.name));
  if (input.name && !member.name) member.name = cleanName(input.name);
  member.points += amount;
  member.lifetimePoints += amount;
  member.lastVisitAt = now();
  addHistory(member, { type: "earn", points: amount, amount, note: input.note });
  await store.set(key, member);
  return { member, earned: amount };
}

// Staff adding someone by email (e.g. they forgot to tick the box). Optionally
// adds points for what they spent today. Refuses if they're already a member.
export async function addMember(store: MemberStore, input: { email: string; name: string; amount: number }) {
  const key = normaliseEmail(input.email);
  if (await store.get(key)) throw new LoyaltyError("This email is already a member. Search for them instead.");
  const amount = Math.floor(Number(input.amount) || 0);
  if (amount < 0 || amount > 20000) throw new LoyaltyError("Invalid amount");
  const member = newMember(key, cleanName(input.name));
  if (amount > 0) {
    member.points = amount;
    member.lifetimePoints = amount;
    addHistory(member, { type: "earn", points: amount, amount, note: "Added by staff" });
  }
  await store.set(key, member);
  return { member, earned: amount };
}

export async function redeem(store: MemberStore, input: { email: string; tierId: string }) {
  const key = normaliseEmail(input.email);
  const member = await store.get(key);
  if (!member) throw new LoyaltyError("Member not found");
  const tier = REWARD_TIERS.find((item) => item.id === input.tierId);
  if (!tier) throw new LoyaltyError("Unknown reward");
  if (member.points < tier.points) throw new LoyaltyError(`Not enough points: ${member.points} of ${tier.points}`);
  member.points -= tier.points;
  addHistory(member, { type: "redeem", points: -tier.points, note: tier.title });
  await store.set(key, member);
  return { member, tier };
}

export async function adjust(store: MemberStore, input: { email: string; points: number; note?: string }) {
  const key = normaliseEmail(input.email);
  const member = await store.get(key);
  if (!member) throw new LoyaltyError("Member not found");
  const points = Math.trunc(Number(input.points));
  if (!Number.isFinite(points) || points === 0) throw new LoyaltyError("Enter a number of points");
  if (member.points + points < 0) throw new LoyaltyError("Points can't go below zero");
  member.points += points;
  if (points > 0) member.lifetimePoints += points;
  addHistory(member, { type: "adjust", points, note: (input.note || "").slice(0, 200) });
  await store.set(key, member);
  return { member };
}

export async function transfer(store: MemberStore, input: { from: string; to: string; points: number; toName?: string }) {
  const fromKey = normaliseEmail(input.from);
  const toKey = normaliseEmail(input.to);
  if (fromKey === toKey) throw new LoyaltyError("Choose a different email to move points to");
  const from = await store.get(fromKey);
  if (!from) throw new LoyaltyError("Member not found");
  const points = Math.trunc(Number(input.points));
  if (!Number.isFinite(points) || points <= 0) throw new LoyaltyError("Enter a number of points");
  if (points > from.points) throw new LoyaltyError(`Only ${from.points} points available`);
  const to = (await store.get(toKey)) || newMember(toKey, cleanName(input.toName || ""));
  from.points -= points;
  to.points += points;
  to.lastVisitAt = now();
  addHistory(from, { type: "transfer-out", points: -points, note: `Moved to ${toKey}` });
  addHistory(to, { type: "transfer-in", points, note: `Moved from ${fromKey}` });
  await store.set(toKey, to);
  await store.set(fromKey, from);
  return { from, to };
}

// Lists every member, deleting anyone who hasn't visited for two years.
export async function listMembers(store: MemberStore) {
  const keys = await store.list();
  const members: Member[] = [];
  for (const key of keys) {
    const member = await store.get(key);
    if (!member) continue;
    if (isInactive(member)) {
      await store.delete(key);
      continue;
    }
    members.push(member);
  }
  return members.sort((a, b) => b.lastVisitAt.localeCompare(a.lastVisitAt));
}

// A short summary for emails: today's points, balance and rewards.
export function summary(member: Member, recentMinutes = 30) {
  const cutoff = Date.now() - recentMinutes * 60 * 1000;
  // Points from this visit: the latest earning, if it was in the last half hour.
  const latest = member.history.find((entry) => entry.type === "earn");
  const earnedToday = latest && new Date(latest.at).getTime() >= cutoff ? latest.points : 0;
  return {
    earnedToday,
    points: member.points,
    available: availableRewards(member.points),
    next: nextReward(member.points),
  };
}

const escapeHtml = (value: string) =>
  value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const SERIF = "Georgia, 'Times New Roman', serif";
const TIER_NOTES: Record<string, string> = {
  "shorter-bar": "for your piercing",
  "30-off": "anything in store",
  "gold-15": "up to £90 off",
  "gold-30": "up to £200 off",
};
const TIER_SHORT: Record<string, string> = {
  "shorter-bar": "Free shorter bar",
  "30-off": "£30 off",
  "gold-15": "15% off gold",
  "gold-30": "30% off gold",
};

function tierCell(tier: RewardTier, unlocked: boolean) {
  const bg = unlocked ? "#e8ece0" : "#fbf8f2";
  const border = unlocked ? "#b9c6aa" : "#e3d8bf";
  const badge = unlocked
    ? `<div style="margin-top:8px;font-family:Arial,sans-serif;font-size:11px;font-weight:bold;letter-spacing:1px;color:#526545;">&#10003; READY TO CLAIM</div>`
    : "";
  return `<td width="50%" valign="top" style="padding:6px;">
      <div style="background:${bg};border:1px solid ${border};border-radius:10px;padding:16px 10px;text-align:center;">
        <div style="font-family:${SERIF};font-size:34px;font-weight:bold;line-height:1;color:#8a6d36;">${tier.points}</div>
        <div style="font-family:Arial,sans-serif;font-size:10px;letter-spacing:2px;color:#8b8570;margin-top:3px;">POINTS</div>
        <div style="font-family:${SERIF};font-size:17px;font-weight:bold;color:#34402b;margin-top:10px;">${escapeHtml(TIER_SHORT[tier.id] ?? tier.title)}</div>
        <div style="font-family:Arial,sans-serif;font-size:12px;color:#6a705f;margin-top:2px;">${escapeHtml(TIER_NOTES[tier.id] ?? "")}</div>
        ${badge}
      </div>
    </td>`;
}

export function rewardsEmailBlock(member: Member) {
  const info = summary(member);
  const lines: string[] = [];
  if (info.earnedToday > 0) lines.push(`You earned ${info.earnedToday} points with this visit.`);
  lines.push(`Your balance is ${info.points} points.`);
  let readyLine = "";
  if (info.available.length) {
    const titles = info.available.map((tier) => tier.title);
    readyLine = titles.length === 1
      ? `${titles[0]}. Just ask us on your next visit.`
      : `Choose from: ${titles.slice(0, -1).join(", ")} or ${titles[titles.length - 1]}. Just ask us on your next visit.`;
    lines.push(`You have a reward ready to use: ${readyLine}`);
  } else if (info.next) {
    lines.push(`Collect ${info.next.points - info.points} more points for ${info.next.title.toLowerCase()}.`);
  }
  const rules = `Points: 1 for every £1 you spend. ${REWARD_RULES}`;
  const text = `GOLDEN VINE REWARDS\n${lines.join("\n")}\n\nRewards:\n${REWARD_TIERS.map((t) => `${t.points} points: ${t.title} (${TIER_NOTES[t.id] ?? ""})`).join("\n")}\n${rules}\n`;

  const earned = info.earnedToday > 0
    ? `<div style="display:inline-block;margin-top:10px;background:#e8ece0;color:#526545;border-radius:999px;padding:5px 14px;font-family:Arial,sans-serif;font-size:13px;font-weight:bold;">+${info.earnedToday} points with this visit</div>`
    : "";

  let status = "";
  if (info.available.length) {
    status = `<div style="background:#fffae7;border:2px solid #c9a84c;border-radius:10px;padding:16px 18px;margin:18px 0 6px;text-align:center;">
        <div style="font-family:${SERIF};font-size:22px;font-weight:bold;color:#34402b;">&#127873; You have a reward to claim!</div>
        <div style="font-family:Arial,sans-serif;font-size:14px;color:#4a5440;margin-top:6px;">${escapeHtml(readyLine)}</div>
      </div>`;
  } else if (info.next) {
    const pct = Math.max(4, Math.min(100, Math.round((info.points / info.next.points) * 100)));
    status = `<div style="margin:18px 0 6px;text-align:center;">
        <div style="font-family:Arial,sans-serif;font-size:14px;color:#4a5440;margin-bottom:8px;"><b>${info.next.points - info.points} more points</b> until ${escapeHtml(info.next.title.toLowerCase())}</div>
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;"><tr>
          <td width="${pct}%" style="background:#c9a84c;height:10px;border-radius:5px 0 0 5px;font-size:0;line-height:0;">&nbsp;</td>
          <td style="background:#ece5d6;height:10px;border-radius:0 5px 5px 0;font-size:0;line-height:0;">&nbsp;</td>
        </tr></table>
      </div>`;
  }

  const rows: string[] = [];
  for (let i = 0; i < REWARD_TIERS.length; i += 2) {
    rows.push(`<tr>${REWARD_TIERS.slice(i, i + 2).map((t) => tierCell(t, info.points >= t.points)).join("")}</tr>`);
  }

  const html = `<div style="background:#f3ede2;border:2px solid #d6c59c;border-radius:14px;padding:24px 18px 18px;margin:0 0 24px;text-align:center;">
    <div style="font-family:Arial,sans-serif;font-size:11px;font-weight:bold;letter-spacing:3px;color:#8a6d36;">GOLDEN VINE</div>
    <div style="font-family:${SERIF};font-style:italic;font-size:38px;line-height:1.1;color:#34402b;">Rewards</div>
    <div style="background:#ffffff;border:1px solid #e3d8bf;border-radius:12px;padding:18px 12px;margin-top:16px;">
      <div style="font-family:Arial,sans-serif;font-size:11px;letter-spacing:2px;color:#8b8570;">YOUR POINTS</div>
      <div style="font-family:${SERIF};font-size:60px;font-weight:bold;line-height:1.05;color:#8a6d36;">${info.points}</div>
      ${earned}
    </div>
    ${status}
    <div style="font-family:Arial,sans-serif;font-size:13px;color:#4a5440;margin:16px 0 4px;">Earn <b>1 point</b> for every <b>£1</b> you spend</div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:separate;">${rows.join("")}</table>
    <div style="font-family:Arial,sans-serif;font-size:11px;color:#8b8570;margin-top:10px;">${escapeHtml(REWARD_RULES)} Points end after two years without a visit.</div>
  </div>`;
  return { text, html, info };
}
