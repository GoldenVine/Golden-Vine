// Connects the rewards records to Netlify Blobs. Functions written in the
// older "handler" style must pass their event to connectLambda first.
import { connectLambda, getStore } from "@netlify/blobs";
import type { Member, MemberStore } from "./loyalty";

export function memberStore(event: unknown): MemberStore {
  connectLambda(event as Parameters<typeof connectLambda>[0]);
  // Default (eventual) consistency: "strong" reads aren't available to
  // functions written in the older handler style.
  const store = getStore("loyalty");
  // Keys are encoded so that any email address is a safe key.
  const k = (email: string) => encodeURIComponent(email);
  return {
    async get(key) {
      return ((await store.get(k(key), { type: "json" })) as Member | null) || null;
    },
    async set(key, member) {
      await store.setJSON(k(key), member);
    },
    async delete(key) {
      await store.delete(k(key));
    },
    async list() {
      const { blobs } = await store.list();
      return blobs.map((blob) => decodeURIComponent(blob.key));
    },
  };
}

// Looks up a member without failing the caller if Blobs isn't available.
export async function findMember(event: unknown, email: string) {
  try {
    return await memberStore(event).get(email.trim().toLowerCase());
  } catch (error) {
    console.error("Rewards lookup failed", error);
    return null;
  }
}
