import { PRIVATE_CREDENTIAL, PRIVATE_PEER, PRIVATE_PREFERENCE_LIMIT, sanitizeNickname, type Member, type PrivateBlocks } from "@dualscreen/shared";
import { PRIVATE_SAFETY_PREFIX } from "../../device/keys";

type People = Record<string, string>;
type Saved = { credential: string; muted: People };
type SavedBlocks = { revision: number; people: People };
const INVITATION_LIMIT = 64;

function validPeople(value: unknown): People {
  if (!value || typeof value !== "object") return {};
  return Object.fromEntries(Object.entries(value)
    .filter(([peer]) => PRIVATE_PEER.test(peer)).slice(0, PRIVATE_PREFERENCE_LIMIT)
    .map(([peer, name]) => [peer, sanitizeNickname(name) ?? ""]));
}

function read(key: string): Saved | null {
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? "null");
    if (!saved || typeof saved.credential !== "string" || !PRIVATE_CREDENTIAL.test(saved.credential)) return null;
    return { credential: saved.credential, muted: validPeople(saved.muted) };
  } catch {
    return null;
  }
}

function blockKeys(key: string) {
  const keys: { name: string; revision: number }[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const name = localStorage.key(i);
    if (!name?.startsWith(key + ":")) continue;
    const revision = Number(name.slice(key.length + 1));
    if (Number.isSafeInteger(revision) && revision >= 0) keys.push({ name, revision });
  }
  return keys;
}

function readBlocks(key: string): SavedBlocks {
  try {
    const latest = blockKeys(key).sort((a, b) => b.revision - a.revision)[0];
    if (latest) return { revision: latest.revision, people: validPeople(JSON.parse(localStorage.getItem(latest.name) ?? "null")) };
  } catch {}
  return { revision: 0, people: {} };
}

export class PrivateSafety {
  supported = false;
  private blocks: SavedBlocks;
  private savedToDisk = true;
  private blocksSaved = true;
  private notify?: (warning?: string) => void;
  private stopListening?: () => void;
  constructor(readonly key: string, private saved: Saved) {
    this.blocks = readBlocks(key);
  }

  private refresh() {
    const latest = read(this.key);
    if (this.savedToDisk && latest?.credential === this.saved.credential) this.saved = latest;
    const blocks = readBlocks(this.key);
    if (blocks.revision >= this.blocks.revision) this.blocks = blocks;
  }

  private save(saved: Saved) {
    this.saved = saved;
    try {
      localStorage.setItem(this.key, JSON.stringify(saved));
      this.savedToDisk = true;
    } catch {
      this.savedToDisk = false;
    }
    return this.savedToDisk;
  }

  hello() {
    this.refresh();
    return { credential: this.saved.credential, blocked: Object.keys(this.blocks.people), revision: this.blocks.revision };
  }

  isMuted(peer: string) { return Object.hasOwn(this.saved.muted, peer); }
  isBlocked(peer: string) { return Object.hasOwn(this.blocks.people, peer); }
  hides(peer?: string) { return Boolean(peer && (this.isMuted(peer) || this.isBlocked(peer))); }

  observe(notify: (warning?: string) => void) {
    this.notify = notify;
    const update = ({ key }: StorageEvent) => {
      if (key !== this.key && key !== null && !key.startsWith(this.key + ":")) return;
      this.refresh();
      notify();
    };
    globalThis.addEventListener?.("storage", update);
    this.stopListening = () => globalThis.removeEventListener?.("storage", update);
  }

  dispose() { this.stopListening?.(); }

  mute(peer: string, name?: string) {
    if (!PRIVATE_PEER.test(peer)) return false;
    this.refresh();
    const muted = { ...this.saved.muted };
    if (name === undefined) delete muted[peer];
    else {
      if (!Object.hasOwn(muted, peer) && Object.keys(muted).length >= PRIVATE_PREFERENCE_LIMIT) return false;
      muted[peer] = name;
    }
    return this.save({ ...this.saved, muted });
  }

  syncBlocks(snapshot: PrivateBlocks | undefined, members: Member[]) {
    this.supported = Boolean(snapshot && Array.isArray(snapshot.blocked));
    if (!this.supported || !snapshot || !Number.isSafeInteger(snapshot.revision) || snapshot.revision < 0) return;
    this.refresh();
    if (snapshot.revision < this.blocks.revision) return;
    const previous = this.blocks.people;
    const people = Object.fromEntries(snapshot.blocked.filter((peer) => typeof peer === "string" && PRIVATE_PEER.test(peer))
      .slice(0, PRIVATE_PREFERENCE_LIMIT)
      .map((peer) => [peer, members.find((member) => member.peer === peer)?.nickname || previous[peer] || ""]));
    const { revision } = snapshot;
    if (this.blocksSaved && revision === this.blocks.revision && JSON.stringify(previous) === JSON.stringify(people)) return;
    this.blocks = { revision, people };
    try {
      // Separate revision keys keep out-of-order tabs from overwriting the latest
      // acknowledged set, even when Web Locks are unavailable.
      localStorage.setItem(this.key + ":" + revision, JSON.stringify(people));
      const newest = readBlocks(this.key);
      this.blocks = newest;
      for (const entry of blockKeys(this.key)) {
        if (entry.revision < newest.revision) localStorage.removeItem(entry.name);
      }
      this.blocksSaved = true;
      this.notify?.();
    } catch {
      this.blocksSaved = false;
      this.notify?.("Blocks could not be saved on this device.");
    }
  }

  entries() {
    const { muted } = this.saved;
    const blocked = this.blocks.people;
    return [...new Set([...Object.keys(muted), ...Object.keys(blocked)])].map((peer) => ({
      peer, nickname: muted[peer] || blocked[peer] || "Previous participant",
      muted: Object.hasOwn(muted, peer), blocked: Object.hasOwn(blocked, peer),
    }));
  }
}

export async function openPrivateSafety(session: string) {
  function load() {
    const key = PRIVATE_SAFETY_PREFIX + session;
    try {
      const saved = read(key);
      if (saved) return new PrivateSafety(key, saved);
      let count = 0;
      for (let i = 0; i < localStorage.length; i++) {
        const name = localStorage.key(i);
        if (name?.startsWith(PRIVATE_SAFETY_PREFIX) && !name.slice(PRIVATE_SAFETY_PREFIX.length).includes(":")) count++;
      }
      if (count >= INVITATION_LIMIT) return null;
      const credential = Array.from(crypto.getRandomValues(new Uint8Array(32)), (byte) => byte.toString(16).padStart(2, "0")).join("");
      const fresh = { credential, muted: {} };
      localStorage.setItem(key, JSON.stringify(fresh));
      return new PrivateSafety(key, fresh);
    } catch {
      return null;
    }
  }
  return navigator.locks ? navigator.locks.request("pc-private-safety", load) : load();
}
