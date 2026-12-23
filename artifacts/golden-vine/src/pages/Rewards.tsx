import { useEffect, useMemo, useState, type FormEvent } from "react";
import { AlertCircle, ArrowLeft, Check, LockKeyhole, Search, UserPlus } from "lucide-react";
import { Seo } from "@/components/Seo";
import { useNoAutofill } from "@/lib/noAutofill";
import { RewardsError, readStaffPin, rewardsRequest, saveStaffPin, type Member, type RewardTier } from "@/lib/rewards";

// Staff-only page for Golden Vine Rewards: find a member, redeem rewards,
// adjust or move points, and remove members. Every action needs the staff PIN
// (STAFF_PIN in Netlify), which this iPad remembers after signing in.

const formatDate = (value: string) => {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
};

const HISTORY_LABELS: Record<string, string> = {
  earn: "Earned",
  redeem: "Redeemed",
  adjust: "Adjusted",
  "transfer-in": "Moved in",
  "transfer-out": "Moved out",
  join: "Joined",
};

function SignIn({ onSignedIn }: { onSignedIn: (pin: string) => void }) {
  const [pin, setPin] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await rewardsRequest("verify", {}, pin.trim());
      saveStaffPin(pin.trim());
      onSignedIn(pin.trim());
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Couldn’t sign in.");
    } finally {
      setBusy(false);
    }
  };
  return <form className="ns-card ns-card-pad ns-rewards-signin" onSubmit={submit}>
    <h2 className="ns-policy-title">Staff sign in</h2>
    <p className="ns-policy-copy">Enter the staff PIN. This iPad will remember it, so points from consent forms and purchases are added automatically.</p>
    <div className="ns-field"><label className="ns-label" htmlFor="pin">Staff PIN</label><input className="ns-input" id="pin" type="password" autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} value={pin} onChange={(event) => setPin(event.target.value)} /></div>
    {error ? <div className="ns-submit-error" role="alert"><AlertCircle size={17} />{error}</div> : null}
    <button className="ns-button ns-button-primary" type="submit" disabled={busy || !pin.trim()}>{busy ? "Checking…" : "Sign in"} <LockKeyhole size={15} /></button>
  </form>;
}

function MemberPanel({ member, tiers, rules, onChanged, onRemoved, onBack }: {
  member: Member;
  tiers: RewardTier[];
  rules: string;
  onChanged: (members: Member[]) => void;
  onRemoved: (email: string) => void;
  onBack: () => void;
}) {
  const [confirming, setConfirming] = useState<string | null>(null);
  const [adjustPoints, setAdjustPoints] = useState("");
  const [adjustNote, setAdjustNote] = useState("");
  const [moveTo, setMoveTo] = useState("");
  const [movePoints, setMovePoints] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const run = async (label: string, action: () => Promise<Member[]>) => {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      onChanged(await action());
      setMessage(label);
      setConfirming(null);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "That didn’t work.");
    } finally {
      setBusy(false);
    }
  };

  const redeem = (tier: RewardTier) => run(`Redeemed: ${tier.title}. ${tier.points} points taken off.`, async () => {
    const result = await rewardsRequest<{ member: Member }>("redeem", { email: member.email, tierId: tier.id });
    return [result.member];
  });
  const adjust = () => run("Points updated.", async () => {
    const result = await rewardsRequest<{ member: Member }>("adjust", { email: member.email, points: Number(adjustPoints), note: adjustNote });
    setAdjustPoints("");
    setAdjustNote("");
    return [result.member];
  });
  const move = () => run(`Moved ${movePoints} points to ${moveTo.trim().toLowerCase()}.`, async () => {
    const result = await rewardsRequest<{ from: Member; to: Member }>("transfer", { from: member.email, to: moveTo.trim(), points: Number(movePoints) });
    setMoveTo("");
    setMovePoints("");
    return [result.from, result.to];
  });
  const remove = async () => {
    setBusy(true);
    setError("");
    try {
      await rewardsRequest("remove", { email: member.email });
      onRemoved(member.email);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "That didn’t work.");
      setBusy(false);
    }
  };

  return <div className="ns-card ns-card-pad ns-member">
    <button type="button" className="ns-button ns-button-quiet ns-member-back" onClick={onBack}><ArrowLeft size={15} /> All members</button>
    <h2 className="ns-policy-title">{member.name || member.email}</h2>
    <p className="ns-policy-copy">{member.email} · joined {formatDate(member.joinedAt)} · last visit {formatDate(member.lastVisitAt)}</p>
    <p className="ns-member-points"><strong>{member.points}</strong> points <span>({member.lifetimePoints} earned in total)</span></p>

    <h3 className="ns-member-heading">Rewards</h3>
    <p className="ns-policy-copy">{rules}</p>
    <div className="ns-tier-list">
      {tiers.map((tier) => {
        const canUse = member.points >= tier.points;
        return <div key={tier.id} className={`ns-tier ${canUse ? "is-ready" : ""}`}>
          <div><strong>{tier.title}</strong><span>{tier.points} points · {tier.detail}</span></div>
          {confirming === tier.id
            ? <div className="ns-tier-confirm"><button type="button" className="ns-button ns-button-primary" disabled={busy} onClick={() => void redeem(tier)}>Confirm</button><button type="button" className="ns-button ns-button-quiet" onClick={() => setConfirming(null)}>Cancel</button></div>
            : <button type="button" className="ns-button ns-button-primary" disabled={!canUse || busy} onClick={() => setConfirming(tier.id)}>{canUse ? "Redeem" : `${tier.points - member.points} to go`}</button>}
        </div>;
      })}
    </div>

    <h3 className="ns-member-heading">Adjust points</h3>
    <p className="ns-policy-copy">Use a minus sign to take points off, e.g. -20.</p>
    <div className="ns-grid ns-grid-2">
      <div className="ns-field"><label className="ns-label" htmlFor="adjustPoints">Points</label><input className="ns-input" id="adjustPoints" inputMode="numeric" value={adjustPoints} onChange={(event) => setAdjustPoints(event.target.value.replace(/[^0-9-]/g, ""))} placeholder="e.g. 25 or -25" /></div>
      <div className="ns-field"><label className="ns-label" htmlFor="adjustNote">Reason</label><input className="ns-input" id="adjustNote" value={adjustNote} onChange={(event) => setAdjustNote(event.target.value)} placeholder="e.g. missed purchase on 3 Dec" /></div>
    </div>
    <button type="button" className="ns-button ns-button-primary" disabled={busy || !/^-?\d+$/.test(adjustPoints) || Number(adjustPoints) === 0} onClick={() => void adjust()}>Update points</button>

    <h3 className="ns-member-heading">Move points to another email</h3>
    <p className="ns-policy-copy">For points saved under a family member’s or old email. A new member is created if the email isn’t on the list yet.</p>
    <div className="ns-grid ns-grid-2">
      <div className="ns-field"><label className="ns-label" htmlFor="moveTo">Move to email</label><input className="ns-input" id="moveTo" type="email" value={moveTo} onChange={(event) => setMoveTo(event.target.value)} /></div>
      <div className="ns-field"><label className="ns-label" htmlFor="movePoints">Points to move</label><input className="ns-input" id="movePoints" inputMode="numeric" value={movePoints} onChange={(event) => setMovePoints(event.target.value.replace(/[^0-9]/g, ""))} placeholder={`up to ${member.points}`} /></div>
    </div>
    <button type="button" className="ns-button ns-button-primary" disabled={busy || !moveTo.trim() || !Number(movePoints)} onClick={() => void move()}>Move points</button>

    {message ? <p className="ns-confirmation-note" role="status"><Check size={15} /> {message}</p> : null}
    {error ? <div className="ns-submit-error" role="alert"><AlertCircle size={17} />{error}</div> : null}

    <h3 className="ns-member-heading">History</h3>
    <table className="ns-history"><tbody>
      {member.history.map((entry, index) => <tr key={`${entry.at}-${index}`}><td>{formatDate(entry.at)}</td><td>{HISTORY_LABELS[entry.type] || entry.type}</td><td className={entry.points < 0 ? "is-minus" : ""}>{entry.points > 0 ? `+${entry.points}` : entry.points || ""}</td><td>{entry.note || (entry.amount ? `£${entry.amount}` : "")}</td></tr>)}
    </tbody></table>

    <h3 className="ns-member-heading">Remove member</h3>
    <p className="ns-policy-copy">Deletes their points and history for good, e.g. if they ask to leave the programme.</p>
    {confirming === "remove"
      ? <div className="ns-tier-confirm"><button type="button" className="ns-button ns-button-danger" disabled={busy} onClick={() => void remove()}>Yes, delete {member.email}</button><button type="button" className="ns-button ns-button-quiet" onClick={() => setConfirming(null)}>Cancel</button></div>
      : <button type="button" className="ns-button ns-button-quiet" onClick={() => setConfirming("remove")}>Remove member</button>}
  </div>;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Add someone who forgot to tick the rewards box. Points for today's spend are
// optional; the client can be emailed their points straight away.
function AddMember({ onAdded }: { onAdded: (member: Member) => void }) {
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [amount, setAmount] = useState("");
  const [sendEmail, setSendEmail] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError("");
    setMessage("");
    const cleanEmail = email.trim().toLowerCase();
    if (!EMAIL_PATTERN.test(cleanEmail)) { setError("Enter a valid email address."); return; }
    const spent = amount.trim() ? Number(amount) : 0;
    if (!Number.isFinite(spent) || spent < 0) { setError("Enter the amount spent in pounds, or leave it blank."); return; }
    setBusy(true);
    try {
      const result = await rewardsRequest<{ member: Member; earned: number }>("add", { email: cleanEmail, name: name.trim(), amount: Math.floor(spent) });
      let emailed = false;
      if (sendEmail) {
        try {
          const response = await fetch("/.netlify/functions/send-aftercare", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ formType: "purchase", email: cleanEmail, name: name.trim() }) });
          emailed = response.ok;
        } catch {
          emailed = false;
        }
      }
      onAdded(result.member);
      setMessage(`Added ${result.member.name || result.member.email} with ${result.member.points} points.${sendEmail ? (emailed ? " Their points email is on its way." : " The points email couldn’t be sent.") : ""}`);
      setEmail(""); setName(""); setAmount("");
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Couldn’t add this member.");
    } finally {
      setBusy(false);
    }
  };

  if (!open) return <div>
    <button type="button" className="ns-button ns-button-quiet" onClick={() => { setOpen(true); setMessage(""); }}><UserPlus size={16} /> Add a member by email</button>
    {message ? <p className="ns-policy-copy" role="status"><Check size={15} /> {message}</p> : null}
  </div>;

  return <form className="ns-card ns-card-pad ns-add-member" onSubmit={submit} noValidate>
    <h2 className="ns-policy-title">Add a member</h2>
    <p className="ns-policy-copy">For someone who forgot to tick the rewards box. Only add people who have asked to join.</p>
    <div className="ns-field"><label className="ns-label" htmlFor="addEmail">Email</label><input className="ns-input" id="addEmail" type="email" inputMode="email" autoCapitalize="none" value={email} onChange={(event) => setEmail(event.target.value)} /></div>
    <div className="ns-field"><label className="ns-label" htmlFor="addName">Name (optional)</label><input className="ns-input" id="addName" value={name} onChange={(event) => setName(event.target.value)} /></div>
    <div className="ns-field"><label className="ns-label" htmlFor="addAmount">Spent today in £ (optional)</label><input className="ns-input" id="addAmount" inputMode="decimal" placeholder="e.g. 65" value={amount} onChange={(event) => setAmount(event.target.value.replace(/[^0-9.]/g, ""))} /><small className="ns-policy-copy">1 point per £1. Leave blank to add them with 0 points.</small></div>
    <label className="ns-checkline"><input type="checkbox" checked={sendEmail} onChange={(event) => setSendEmail(event.target.checked)} /><span>Email them their points balance</span></label>
    {error ? <div className="ns-submit-error" role="alert"><AlertCircle size={17} />{error}</div> : null}
    {message ? <p className="ns-policy-copy" role="status"><Check size={15} /> {message}</p> : null}
    <div className="ns-button-row">
      <button type="button" className="ns-button ns-button-quiet" onClick={() => { setOpen(false); setError(""); }}>Close</button>
      <button type="submit" className="ns-button ns-button-primary" disabled={busy}>{busy ? "Adding…" : "Add member"}</button>
    </div>
  </form>;
}

export function Rewards() {
  useNoAutofill();
  const [pin, setPin] = useState(readStaffPin);
  const [members, setMembers] = useState<Member[]>([]);
  const [tiers, setTiers] = useState<RewardTier[]>([]);
  const [rules, setRules] = useState("");
  const [query, setQuery] = useState("");
  const [onlyReady, setOnlyReady] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const load = async () => {
    setLoading(true);
    setError("");
    try {
      const result = await rewardsRequest<{ members: Member[]; tiers: RewardTier[]; rules: string }>("list");
      setMembers(result.members);
      setTiers(result.tiers);
      setRules(result.rules);
    } catch (requestError) {
      if (requestError instanceof RewardsError && requestError.status === 401) {
        saveStaffPin("");
        setPin("");
      }
      setError(requestError instanceof Error ? requestError.message : "Couldn’t load members.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (pin) void load();
  }, [pin]);

  const shown = useMemo(() => {
    const term = query.trim().toLowerCase();
    return members.filter((member) => (!onlyReady || member.available.length) && (!term || member.email.includes(term) || member.name.toLowerCase().includes(term)));
  }, [members, query, onlyReady]);
  const readyCount = members.filter((member) => member.available.length).length;
  const current = members.find((member) => member.email === selected) || null;

  const merge = (changed: Member[]) => setMembers((list) => {
    const next = [...list];
    for (const member of changed) {
      const index = next.findIndex((item) => item.email === member.email);
      if (index >= 0) next[index] = member;
      else next.unshift(member);
    }
    return next;
  });

  return <div className="ns-shell">
    <Seo title="Rewards (staff)" description="Golden Vine Rewards staff page." path="/rewards" noindex />
    <header className="ns-header"><div className="ns-header-inner">
      <div className="ns-wordmark"><span className="ns-wordmark-text">Golden Vine Rewards</span></div>
      {pin ? <button type="button" className="ns-accessibility-toggle" onClick={() => { saveStaffPin(""); setPin(""); setMembers([]); }}>Sign out</button> : <span />}
      <a className="ns-header-note" href="/consent">Consent form</a>
    </div></header>
    <main className="ns-main ns-rewards">
      {!pin ? <SignIn onSignedIn={setPin} /> : current ? <MemberPanel member={current} tiers={tiers} rules={rules} onChanged={merge} onRemoved={(email) => { setMembers((list) => list.filter((item) => item.email !== email)); setSelected(null); }} onBack={() => setSelected(null)} /> : <>
        <div className="ns-card ns-card-pad">
          <div className="ns-rewards-search"><Search size={17} /><input className="ns-input" placeholder="Search by name or email" value={query} onChange={(event) => setQuery(event.target.value)} /></div>
          <label className="ns-checkline"><input type="checkbox" checked={onlyReady} onChange={(event) => setOnlyReady(event.target.checked)} /><span>Only show members with a reward available ({readyCount})</span></label>
        </div>
        <AddMember onAdded={(member) => merge([member])} />
        {error ? <div className="ns-submit-error" role="alert"><AlertCircle size={17} />{error}</div> : null}
        {loading ? <p className="ns-policy-copy">Loading members…</p> : null}
        {!loading && !shown.length ? <p className="ns-policy-copy">{members.length ? "No members match." : "No members yet. Clients join by ticking the rewards box on the piercing consent form or a Purchase only entry."}</p> : null}
        <ul className="ns-member-list">
          {shown.map((member) => <li key={member.email}><button type="button" onClick={() => setSelected(member.email)}>
            <span><strong>{member.name || member.email}</strong><small>{member.email}</small></span>
            <span className="ns-member-list-points">{member.points} pts{member.available.length ? <em>Reward available</em> : null}</span>
          </button></li>)}
        </ul>
      </>}
    </main>
  </div>;
}
