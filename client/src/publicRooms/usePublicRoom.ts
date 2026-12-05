import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { PublicReportReason } from "@dualscreen/shared";
import { uuid } from "../util/uuid";
import { forgetPublicGuest, publicCredentialFormat, readPublicGuest, storePublicGuest, subscribePublicGuest } from "./guestData";

export type RoomId = "public:lobby" | "public:sketch";
export type Discovery = { rulesVersion: number; siteKey: string; rooms: { id: RoomId; name: string }[] };
export type PublicGuest = { guestId: string; nickname: string; color: number };
export type Drawing = { w: number; h: number; data: string; text?: string };
export type PublicDrawing = { drawingId: string; author: PublicGuest; drawing: Drawing; expiresAt: number };
export type Preference = { targetGuestId: string; muted: boolean; blocked: boolean };
export const reasons = [
  ["harassment", "Harassment"],
  ["inappropriate_name", "Inappropriate name"],
  ["unsafe_content", "Unsafe content"],
  ["child_safety", "Child safety"],
  ["threats", "Threats of harm"],
  ["illegal_content", "Illegal content"],
  ["personal_information", "Personal information"],
  ["spam", "Spam"],
  ["other", "Other behaviour"],
] as const satisfies ReadonlyArray<readonly [PublicReportReason, string]>;
export type Reason = PublicReportReason;

type Operation =
  | ({ t: "send" } & Omit<Drawing, "text">)
  | { t: "text"; text: string }
  | ({ t: "preference" } & Preference)
  | { t: "report"; targetGuestId: string; drawingId?: string; reason: Reason };
type WireFrame =
  | { t: "welcome"; room: RoomId; member: PublicGuest; credential: string; preferences: Preference[]; postAfter?: number }
  | { t: "presence"; members: PublicGuest[] }
  | { t: "snapshot"; drawings: PublicDrawing[] }
  | ({ t: "drawing" } & PublicDrawing)
  | { t: "remove"; drawingIds: string[] }
  | { t: "forget_guest_preference"; guestId: string }
  | { t: "ack"; id: string }
  | { t: "report_ack"; id: string }
  | { t: "preference_ack"; id: string; preference: Preference }
  | { t: "error"; id?: string; code: string };
type View = {
  status: "idle" | "joining" | "connected";
  guest?: PublicGuest;
  members: PublicGuest[];
  drawings: PublicDrawing[];
  preferences: Preference[];
  postAfter?: number;
};

const initial: View = { status: "idle", members: [], drawings: [], preferences: [] };

const errors: Record<string, string> = {
  admission_timeout: "The room took too long to respond. Try joining again.",
  disabled: "Public rooms are currently unavailable.",
  public_closed: "Public rooms are closed right now.",
  full: "This public room is full. Choose another room or try again later.",
  invalid_credential: "This guest credential expired. Join again to create a new guest.",
  invalid_target: "That guest or drawing is unavailable for this action.",
  rules_required: "The rules changed. Close this panel and open Public rooms again.",
  invalid_name: "Choose a nickname without links, slurs or staff titles.",
  rename_required: "Your public nickname was reported. Choose a different name to join.",
  filtered_text: "This message contains a link or language that public rooms block.",
  challenge_required: "The security check was not accepted. Complete a new one and try again.",
  not_in_room: "Your public room connection expired. Join again.",
  held: "Your drawings are on hold for review.",
  drawing_removed: "This drawing was removed.",
  suspended: "This guest is temporarily suspended from public rooms.",
  muted: "Posting is temporarily muted for this guest. You can submit an appeal.",
  banned: "This guest cannot join public rooms. You can submit an appeal.",
  posting_cooldown: "New guests wait briefly before posting. Try again in a moment.",
  enrollment_cooldown: "New public guest access is temporarily unavailable. Try again later.",
  replaced: "This guest joined from another tab.",
  busy: "The public relay is busy. Try again.",
  rate_limited: "Too many requests. Wait a moment and try again.",
  bad_drawing: "This drawing could not be sent. Clear a little ink and try again.",
  case_full: "This case already has the maximum number of reports.",
  preference_limit: "Your saved mute and block list is full.",
  deleted_guest: "This public guest was disconnected after a deletion request.",
};

export function usePublicRoom() {
  const [view, setView] = useState<View>(initial);
  const [status, setStatus] = useState("");
  const [problem, setProblem] = useState("");
  const [pending, setPending] = useState<Operation["t"]>();
  const [lastDrawingAck, setLastDrawingAck] = useState("");
  const [lastTextAck, setLastTextAck] = useState("");
  const [lastReportAck, setLastReportAck] = useState("");
  const [reportedGuests, setReportedGuests] = useState<ReadonlySet<string>>(new Set());
  const socket = useRef<WebSocket | null>(null);
  const activeCredential = useRef<string | undefined>(undefined);
  const storedCredential = useSyncExternalStore(subscribePublicGuest, readPublicGuest);
  const timer = useRef<number | undefined>(undefined);
  const keepAlive = useRef<number | undefined>(undefined);
  const stopTimers = useCallback(() => {
    window.clearTimeout(timer.current);
    window.clearInterval(keepAlive.current);
  }, []);
  const operation = useRef<{ id: string; type: Operation["t"] } | null>(null);

  const reset = useCallback(() => {
    stopTimers();
    operation.current = null;
    activeCredential.current = undefined;
    setPending(undefined);
    setReportedGuests(new Set());
    setView(initial);
  }, [stopTimers]);

  const leave = useCallback(() => {
    const channel = socket.current;
    socket.current = null;
    channel?.close();
    reset();
  }, [reset]);

  useEffect(() => {
    const pageHide = () => leave();
    window.addEventListener("pagehide", pageHide);
    return () => {
      window.removeEventListener("pagehide", pageHide);
      const channel = socket.current;
      socket.current = null;
      channel?.close();
      stopTimers();
    };
  }, [leave, stopTimers]);

  function join(room: RoomId, nickname: string, rulesVersion: number, turnstileToken: string) {
    if (socket.current || !turnstileToken) return;
    const credential = readPublicGuest();
    setStatus("");
    setProblem("");
    setView({ ...initial, status: "joining" });
    const url = new URL("/ws/public", location.href);
    url.protocol = location.protocol === "https:" ? "wss:" : "ws:";
    const channel = new WebSocket(url);
    socket.current = channel;
    let admitted = false;
    let hadError = false;
    timer.current = window.setTimeout(() => {
      hadError = true;
      setProblem(errors.admission_timeout);
      leave();
    }, 10_000);

    channel.addEventListener("open", () => {
      if (socket.current === channel) {
        channel.send(JSON.stringify({
          t: "hello", v: 1, room, nickname, color: 0, rulesVersion, credential, ageConfirmed: true, turnstileToken,
        }));
      }
    });
    channel.addEventListener("message", (event) => {
      if (socket.current !== channel || typeof event.data !== "string") return;
      let frame: WireFrame;
      try { frame = JSON.parse(event.data); } catch { return; }
      if (frame.t === "welcome" && !admitted && frame.room === room && publicCredentialFormat.test(frame.credential)) {
        admitted = true;
        activeCredential.current = frame.credential;
        storePublicGuest(frame.credential);
        window.clearTimeout(timer.current);
        keepAlive.current = window.setInterval(() => {
          if (socket.current !== channel || channel.readyState !== WebSocket.OPEN) return;
          channel.send('{"t":"ping"}');
          const now = Date.now();
          setView((old) => old.drawings.some(({ expiresAt }) => expiresAt <= now)
            ? { ...old, drawings: old.drawings.filter(({ expiresAt }) => expiresAt > now) } : old);
        }, 20_000);
        setView({ ...initial, status: "connected", guest: frame.member, preferences: frame.preferences,
          postAfter: Number.isSafeInteger(frame.postAfter) ? frame.postAfter : undefined });
        return;
      }
      if (frame.t === "error") {
        const matching = operation.current && (!frame.id || operation.current.id === frame.id);
        if (matching) {
          window.clearTimeout(timer.current);
          operation.current = null;
          setPending(undefined);
        }
        if (frame.code === "invalid_credential" && credential) forgetPublicGuest(credential);
        if (!admitted || !frame.id && !matching) hadError = true;
        setStatus("");
        setProblem(errors[frame.code] ?? "Public chat could not complete that request. Try again.");
        return;
      }
      if (!admitted) return;
      switch (frame.t) {
        case "presence":
          setView((old) => ({ ...old, members: frame.members }));
          break;
        case "snapshot":
          setView((old) => ({ ...old, drawings: frame.drawings }));
          break;
        case "drawing":
          setView((old) => old.drawings.some(({ drawingId }) => drawingId === frame.drawingId) ? old
            : { ...old, drawings: [...old.drawings, frame].slice(-64) });
          break;
        case "remove":
          setView((old) => ({ ...old, drawings: old.drawings.filter(({ drawingId }) => !frame.drawingIds.includes(drawingId)) }));
          break;
        case "forget_guest_preference":
          setView((old) => ({ ...old, preferences: old.preferences.filter(({ targetGuestId }) => targetGuestId !== frame.guestId) }));
          break;
        case "ack":
        case "preference_ack":
        case "report_ack": {
          const sent = operation.current;
          if (sent?.id !== frame.id) break;
          window.clearTimeout(timer.current);
          operation.current = null;
          setPending(undefined);
          setProblem("");
          if (frame.t === "ack") {
            if (sent.type === "text") {
              setStatus("Message sent.");
              setLastTextAck(frame.id);
            } else {
              setStatus("Drawing sent.");
              setLastDrawingAck(frame.id);
            }
          } else if (frame.t === "report_ack") {
            setStatus("Report sent.");
            setLastReportAck(frame.id);
          } else {
            const preference = frame.preference;
            setView((old) => {
              const next = old.preferences.filter(({ targetGuestId }) => targetGuestId !== preference.targetGuestId);
              if (preference.muted || preference.blocked) next.push(preference);
              return { ...old, preferences: next };
            });
            setStatus("Safety preference saved.");
          }
          break;
        }
      }
    });
    channel.addEventListener("close", () => {
      if (socket.current !== channel) return;
      socket.current = null;
      reset();
      setStatus("");
      if (!hadError) setProblem(admitted ? "Disconnected from the public room." : "Could not reach the public room.");
    });
    return true;
  }

  function request(input: Operation) {
    const channel = socket.current;
    if (!channel || channel.readyState !== WebSocket.OPEN || operation.current || view.status !== "connected") return;
    const id = uuid();
    operation.current = { id, type: input.t };
    if (input.t === "report") {
      setReportedGuests((current) => new Set([...current, input.targetGuestId]));
    }
    setPending(input.t);
    setProblem("");
    setStatus("");
    channel.send(JSON.stringify({ ...input, id }));
    timer.current = window.setTimeout(() => {
      leave();
      setProblem("The public relay did not respond. Join again to continue.");
    }, 16_000);
  }

  return { view, status, problem, pending, lastDrawingAck, lastTextAck, lastReportAck, reportedGuests, join, leave, request,
    credential: activeCredential.current ?? storedCredential,
    finishDeletion: () => { leave(); setStatus(""); setProblem(""); },
  };
}
