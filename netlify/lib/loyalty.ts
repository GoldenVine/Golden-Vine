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

export function rewardsEmailBlock(member: Member) {
  const info = summary(member);
  const lines: string[] = [];
  if (info.earnedToday > 0) lines.push(`You earned ${info.earnedToday} points with this visit.`);
  lines.push(`Your balance is ${info.points} points.`);
  if (info.available.length) {
    const titles = info.available.map((tier) => tier.title);
    lines.push(titles.length === 1
      ? `You have a reward ready to use: ${titles[0]}. Just ask us on your next visit.`
      : `You have a reward ready to use. Choose from: ${titles.slice(0, -1).join(", ")} or ${titles[titles.length - 1]}. Just ask us on your next visit.`);
  } else if (info.next) {
    lines.push(`Collect ${info.next.points - info.points} more points for ${info.next.title.toLowerCase()}.`);
  }
  const rules = `Points: 1 for every £1 you spend. ${REWARD_RULES}`;
  const text = `GOLDEN VINE REWARDS\n${lines.join("\n")}\n${rules}\n`;
  const html = `<div style="border:1px solid #c9a84c;border-radius:10px;padding:16px 20px;margin:0 0 24px;">
    <p style="margin:0 0 8px;font-weight:bold;">Golden Vine Rewards</p>
    ${lines.map((line) => `<p style="margin:0 0 6px;">${escapeHtml(line)}</p>`).join("")}
    <p style="margin:10px 0 0;font-size:13px;color:#5f6b55;">${escapeHtml(rules)}</p>
  </div>`;
  return { text, html, info };
}
