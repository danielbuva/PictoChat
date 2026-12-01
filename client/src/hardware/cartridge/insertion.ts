export type InsertionState =
  | { phase: "idle" }
  | { phase: "held" | "aligning" | "inserting" | "inserted"; cartridgeId: string }
  | { phase: "ejecting" | "returning"; cartridgeId: string; nextId?: string };

export type InsertionEvent =
  | { type: "pickUp" | "insert"; cartridgeId: string }
  | { type: "align" | "aligned" | "seated" | "eject" | "extracted" | "drop" | "returned" | "reset" };

export function advanceInsertion(state: InsertionState, event: InsertionEvent): InsertionState {
  if (event.type === "reset") return { phase: "idle" };

  switch (state.phase) {
    case "idle":
      if (event.type === "pickUp") return { phase: "held", cartridgeId: event.cartridgeId };
      if (event.type === "insert") return { phase: "aligning", cartridgeId: event.cartridgeId };
      break;
    case "held":
      if (event.type === "align") return { phase: "aligning", cartridgeId: state.cartridgeId };
      if (event.type === "drop") return { phase: "returning", cartridgeId: state.cartridgeId };
      if (event.type === "insert") {
        if (event.cartridgeId === state.cartridgeId) return { phase: "aligning", cartridgeId: state.cartridgeId };
        return { phase: "returning", cartridgeId: state.cartridgeId, nextId: event.cartridgeId };
      }
      break;
    case "aligning":
      if (event.type === "aligned") return { phase: "inserting", cartridgeId: state.cartridgeId };
      break;
    case "inserting":
      if (event.type === "seated") return { phase: "inserted", cartridgeId: state.cartridgeId };
      break;
    case "inserted":
      if (event.type === "eject") return { phase: "ejecting", cartridgeId: state.cartridgeId };
      if (event.type === "insert" && event.cartridgeId !== state.cartridgeId) {
        return { phase: "ejecting", cartridgeId: state.cartridgeId, nextId: event.cartridgeId };
      }
      break;
    case "ejecting":
      if (event.type === "extracted") return { ...state, phase: "returning" };
      break;
    case "returning":
      if (event.type === "returned") {
        return state.nextId === undefined ? { phase: "idle" } : { phase: "aligning", cartridgeId: state.nextId };
      }
      break;
  }
  return state;
}
