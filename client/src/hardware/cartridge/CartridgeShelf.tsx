import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, type Ref, type RefObject } from "react";
import { Euler, MathUtils, Plane, Quaternion, Vector3, type Group, type Mesh, type Object3D, type Raycaster } from "three";
import type { CartridgeRecord } from "../../library/types";
import { slabGeometry } from "../geometry";
import type { CartridgeSlotGeometry } from "../types";
import { CartridgeInHand } from "./CartridgeInHand";
import { CartridgeSlot } from "./CartridgeSlot";
import { advanceInsertion, type InsertionEvent, type InsertionState } from "./insertion";
import { CARD_THICKNESS, PUSH_EJECT_SECONDS, cardAtSlot, findSlotSnap, insertionTravel, pushEjectTravel, slotFrame, type CardTransform, type SlotFrame } from "./slot";
import { useCartridgePointer } from "./useCartridgePointer";

export interface CartridgeControls {
  /** Returns whether the request was accepted. Selecting another card ejects the current one first. */
  insert(cartridgeId: string): boolean;
  eject(): boolean;
}

export interface CartridgeShelfOptions {
  cartridges: readonly CartridgeRecord[];
  /** Borrowed images keyed by CartridgeRecord.artworkId. The caller owns their lifetime. */
  artwork?: ReadonlyMap<string, ImageBitmap>;
  controlsRef?: Ref<CartridgeControls>;
  /** Restore an already seated card if the 3D scene was remounted. */
  initialInsertedId?: string | null;
  onInsert?(cartridgeId: string): void;
  onEject?(cartridgeId: string): void;
}

interface CartridgeShelfProps extends CartridgeShelfOptions {
  consoleRef: RefObject<Group | null>;
  slot: CartridgeSlotGeometry;
  consoleWidth: number;
  tableY: number;
  powered: boolean;
  onGrab(active: boolean): void;
  onMotion(): void;
}

const UP = new Vector3(0, 1, 0);
const REST = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -Math.PI / 2);
const TRAY_THICKNESS = 0.13;
const PITCH = 3.78;
const FIRST_Z = 5.0;
const PULL_THRESHOLD = 0.48;
const CLEAR_TRAVEL = -0.13;
const PULL_SETTLE_DISTANCE = 0.0001;
const noRaycast = () => null;

function setTransform(object: Object3D, transform: CardTransform) {
  object.position.copy(transform.position);
  object.quaternion.copy(transform.rotation);
}

function isVisible(object: Object3D | null): boolean {
  for (; object; object = object.parent) {
    if (!object.visible) return false;
  }
  return true;
}

export function CartridgeShelf({ cartridges, artwork, controlsRef, initialInsertedId, onInsert, onEject,
  consoleRef, slot, consoleWidth, tableY, powered, onGrab, onMotion }: CartridgeShelfProps) {
  const { camera, scene } = useThree();
  const mouth = useRef<Group>(null);
  const guide = useRef<Group>(null);
  const ejectButton = useRef<Mesh>(null);
  const meshes = useRef(new Map<string, Mesh>());
  const state = useRef<InsertionState>(initialInsertedId == null
    ? { phase: "idle" } : { phase: "inserted", cartridgeId: initialInsertedId });
  const hand = useRef({ anchor: new Vector3(), offset: new Vector3(), origin: new Vector3(), plane: new Plane(),
    yaw: 0, pitch: 0, aiming: false, pulling: false, pull: 0 });
  const motion = useRef({ elapsed: 0, from: new Vector3(), rotation: new Quaternion(), withdrawal: 0 });
  const firstX = consoleWidth / 2 + 2.25;
  const rows = Math.min(3, cartridges.length);
  const columns = Math.ceil(cartridges.length / 3);
  const rests = useMemo(() => new Map(cartridges.map(({ id }, i) => [id, new Vector3(
    firstX + Math.floor(i / 3) * PITCH,
    tableY + TRAY_THICKNESS + CARD_THICKNESS / 2 + 0.006,
    FIRST_Z - (i % 3) * PITCH,
  )])), [cartridges, firstX, tableY]);
  const previousRests = useRef(rests);
  const tray = useMemo(() => rows && columns
    ? slabGeometry(columns * PITCH + 0.14, rows * PITCH + 0.14, TRAY_THICKNESS, 0.25, 0.25, 0.04)
    : null, [columns, rows]);
  useEffect(() => () => tray?.dispose(), [tray]);

  function currentSlot() {
    const console = consoleRef.current;
    console?.updateWorldMatrix(true, false);
    return slotFrame(slot, console?.matrixWorld);
  }

  function transition(event: InsertionEvent) {
    const previous = state.current;
    let next = advanceInsertion(previous, event);
    if (next === previous) return false;
    if (next.phase === "aligning" && !rests.has(next.cartridgeId)) next = { phase: "idle" };
    state.current = next;
    onMotion();
    motion.current.elapsed = 0;
    if (next.phase !== "idle") {
      const mesh = meshes.current.get(next.cartridgeId);
      if (mesh) {
        motion.current.from.copy(mesh.position);
        motion.current.rotation.copy(mesh.quaternion);
      }
    }
    if (next.phase === "ejecting") motion.current.withdrawal = hand.current.pull;
    hand.current.aiming = false;
    hand.current.pulling = false;
    hand.current.pull = 0;
    if (event.type === "seated" && next.phase === "inserted") onInsert?.(next.cartridgeId);
    if (event.type === "extracted" && previous.phase === "ejecting") onEject?.(previous.cartridgeId);
    return true;
  }

  const insert = (id: string) => rests.has(id) && transition({ type: "insert", cartridgeId: id });
  const eject = () => transition({ type: "eject" });
  const methods = useRef({ insert, eject });
  methods.current = { insert, eject };
  useImperativeHandle(controlsRef, () => ({ insert: (id) => methods.current.insert(id), eject: () => methods.current.eject() }), []);

  useLayoutEffect(() => {
    const active = state.current;
    if (active.phase !== "idle" && !rests.has(active.cartridgeId)) {
      // A restored card may precede the collection load. A deleted card is ejected.
      if (active.phase === "inserted" && previousRests.current.has(active.cartridgeId)) eject();
      if (active.phase === "held" || active.phase === "aligning" || active.phase === "inserting") transition({ type: "reset" });
    }
    for (const [id, position] of rests) {
      if (state.current.phase !== "idle" && state.current.cartridgeId === id) continue;
      const mesh = meshes.current.get(id);
      if (mesh) setTransform(mesh, { position, rotation: REST });
    }
    previousRests.current = rests;
  }, [rests]);

  function heldPose(frame: SlotFrame): CardTransform {
    const { anchor, yaw, pitch } = hand.current;
    const entry = cardAtSlot(frame, 0);
    const distance = anchor.distanceTo(entry.position);
    const blend = 1 - MathUtils.smoothstep(distance, 0.68, 2.8);
    const position = anchor.clone();
    position.y = MathUtils.lerp(anchor.y + 0.95, entry.position.y, blend);
    const cameraNormal = camera.position.clone().sub(position);
    cameraNormal.y = 0;
    cameraNormal.normalize().multiplyScalar(0.32).add(UP).normalize();
    const rotation = new Quaternion().setFromUnitVectors(UP, cameraNormal).multiply(REST);
    rotation.slerp(entry.rotation, blend).multiply(new Quaternion().setFromEuler(new Euler(pitch, yaw, 0, "YXZ")));
    return { position, rotation };
  }

  function pointerTarget(ray: Raycaster) {
    const candidates = [...meshes.current.values()];
    const button = ejectButton.current;
    if (button?.visible) candidates.push(button);
    const hit = ray.intersectObjects(candidates, false)[0];
    if (!hit) return null;
    const nearest = ray.intersectObjects(scene.children, true).find(({ object }) => isVisible(object));
    return nearest?.object === hit.object ? hit.object : null;
  }

  useCartridgePointer(cartridges.length > 0, {
    down(ray, rotate) {
      const hit = pointerTarget(ray);
      const active = state.current;
      if (hit && hit === ejectButton.current && eject()) return "press";
      const card = [...meshes.current].find(([, mesh]) => mesh === hit);
      if (active.phase === "held" && card?.[0] !== active.cartridgeId) {
        transition({ type: "drop" });
        return "press";
      }
      if (!card) return null;
      const [id, mesh] = card;
      const frame = currentSlot();
      const control = hand.current;
      control.plane.setFromNormalAndCoplanarPoint(UP, frame.mouth);
      const point = ray.ray.intersectPlane(control.plane, new Vector3());
      if (!point) return null;
      if (active.phase === "inserted" && active.cartridgeId === id) {
        // A spring-latched slot releases the card when you press it in.
        if (frame.release === "push") return eject() ? "press" : null;
        control.origin.copy(point);
        control.pulling = true;
        return "pull";
      }
      if (active.phase === "idle") {
        transition({ type: "pickUp", cartridgeId: id });
        control.anchor.set(mesh.position.x, frame.mouth.y, mesh.position.z);
        control.yaw = control.pitch = 0;
      } else if (active.phase !== "held") {
        return "press";
      }
      control.offset.subVectors(control.anchor, point);
      return rotate ? "rotate" : "move";
    },
    move(ray, gesture) {
      const control = hand.current;
      const point = ray.ray.intersectPlane(control.plane, new Vector3());
      if (!point) return;
      if (gesture === "move" && state.current.phase === "held") {
        control.anchor.copy(point).add(control.offset);
        control.aiming = true;
      } else if (gesture === "pull" && state.current.phase === "inserted") {
        const distance = Math.max(0, -point.sub(control.origin).dot(currentSlot().inward));
        control.pull = Math.min(distance, PULL_THRESHOLD) * 0.35;
        if (distance >= PULL_THRESHOLD) eject();
      }
    },
    rotate(dx, dy) {
      if (state.current.phase !== "held") return;
      const control = hand.current;
      control.yaw = MathUtils.euclideanModulo(control.yaw + dx * 0.012 + Math.PI, 2 * Math.PI) - Math.PI;
      control.pitch = MathUtils.euclideanModulo(control.pitch + dy * 0.012 + Math.PI, 2 * Math.PI) - Math.PI;
      control.aiming = false;
      onMotion();
    },
    canRotate: () => state.current.phase === "held",
    finish(gesture, moved, cancelled) {
      const control = hand.current;
      control.pulling = false;
      if (state.current.phase !== "held") return;
      if (cancelled) {
        transition({ type: "drop" });
      } else if (gesture === "move" && moved && control.aiming) {
        const frame = currentSlot();
        transition({ type: findSlotSnap(heldPose(frame), frame).snapped ? "align" : "drop" });
      }
      control.aiming = false;
    },
    grab: onGrab,
  });

  useFrame((_, dt) => {
    const frame = currentSlot();
    if (mouth.current) setTransform(mouth.current, { position: frame.mouth, rotation: frame.rotation });
    const active = state.current;
    const mesh = active.phase === "idle" ? null : meshes.current.get(active.cartridgeId);
    if (ejectButton.current) ejectButton.current.visible = active.phase === "inserted" && !!mesh;
    if (guide.current) guide.current.visible = false;
    if (active.phase === "idle") return;
    const control = hand.current;
    const animation = motion.current;
    animation.elapsed += Math.min(0.05, dt);
    // Also finish ejection if a caller removes the record before the animation ends.
    if (!mesh) {
      if (active.phase === "ejecting") transition({ type: "extracted" });
      if (active.phase === "returning") transition({ type: "returned" });
      return;
    }

    switch (active.phase) {
      case "held": {
        const target = heldPose(frame);
        const blend = 1 - Math.exp(-21 * dt);
        mesh.position.lerp(target.position, blend);
        mesh.quaternion.slerp(target.rotation, blend);
        const candidate = findSlotSnap(target, frame);
        if (guide.current && candidate.nearby) {
          setTransform(guide.current, cardAtSlot(frame, 0));
          guide.current.visible = true;
        }
        if (control.aiming && candidate.snapped) transition({ type: "align" });
        break;
      }
      case "aligning": {
        const entry = cardAtSlot(frame, 0);
        const distance = animation.from.distanceTo(entry.position);
        const duration = MathUtils.clamp(distance * 0.043, 0.19, 0.66);
        const t = Math.min(1, animation.elapsed / duration);
        const eased = MathUtils.smoothstep(t, 0, 1);
        mesh.position.lerpVectors(animation.from, entry.position, eased);
        // From the tray, go around the side before banking into the slot.
        const arc = Math.sin(Math.PI * eased);
        mesh.position.z -= arc * Math.min(2.6, distance * 0.22);
        mesh.position.y += arc * Math.min(1.2, distance * 0.13);
        mesh.quaternion.slerpQuaternions(animation.rotation, entry.rotation, eased);
        if (t === 1) transition({ type: "aligned" });
        else onMotion(); // Demand rendering may see an unchanged pose early in the easing curve.
        break;
      }
      case "inserting": {
        const t = animation.elapsed / 0.48;
        setTransform(mesh, cardAtSlot(frame, insertionTravel(t, frame.depth)));
        if (t >= 1) transition({ type: "seated" });
        else onMotion();
        break;
      }
      case "inserted":
        if (!control.pulling && control.pull > 0) {
          control.pull *= Math.exp(-24 * dt);
          if (control.pull < PULL_SETTLE_DISTANCE) control.pull = 0;
          else onMotion();
        }
        setTransform(mesh, cardAtSlot(frame, frame.depth - control.pull));
        break;
      case "ejecting": {
        const push = frame.release === "push";
        const t = Math.min(1, animation.elapsed / (push ? PUSH_EJECT_SECONDS : 0.39));
        const travel = push
          ? pushEjectTravel(t, frame.depth, CLEAR_TRAVEL)
          : MathUtils.lerp(frame.depth - animation.withdrawal, CLEAR_TRAVEL, MathUtils.smoothstep(t, 0, 1) ** 1.55);
        setTransform(mesh, cardAtSlot(frame, travel));
        if (t === 1) transition({ type: "extracted" });
        else onMotion();
        break;
      }
      case "returning": {
        const rest = rests.get(active.cartridgeId);
        if (!rest) {
          transition({ type: "returned" });
          break;
        }
        const t = Math.min(1, animation.elapsed / 0.5);
        const eased = MathUtils.smoothstep(t, 0, 1);
        mesh.position.lerpVectors(animation.from, rest, eased);
        const arc = Math.sin(Math.PI * eased);
        const distance = animation.from.distanceTo(rest);
        mesh.position.y += arc * Math.min(1.5, distance * 0.14);
        mesh.position.z -= arc * Math.min(2.7, distance * 0.22);
        mesh.quaternion.slerpQuaternions(animation.rotation, REST, eased);
        if (t === 1) transition({ type: "returned" });
        else onMotion();
        break;
      }
    }
  });

  return (
    <group name="Cartridge shelf">
      <CartridgeSlot mouthRef={mouth} guideRef={guide} ejectRef={ejectButton} powered={powered} release={slot.release ?? "pull"} />
      {tray && (
        <mesh geometry={tray} raycast={noRaycast} receiveShadow
          position={[firstX + (columns - 1) * PITCH / 2, tableY + TRAY_THICKNESS / 2, FIRST_Z - (rows - 1) * PITCH / 2]}>
          <meshStandardMaterial color="#a69b89" roughness={0.94} />
        </mesh>
      )}
      {cartridges.map((record) => (
        <CartridgeInHand key={record.id} record={record} artwork={record.artworkId ? artwork?.get(record.artworkId) : undefined}
          meshRef={(mesh) => {
            if (mesh) meshes.current.set(record.id, mesh);
            else meshes.current.delete(record.id);
          }} />
      ))}
    </group>
  );
}
