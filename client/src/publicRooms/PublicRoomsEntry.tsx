import { useEffect, useState } from "react";
import { PublicGuestDataEntry } from "./PublicGuestDataEntry";

export function PublicRoomsEntry() {
  const [available, setAvailable] = useState(false);
  const [Discovery, setDiscovery] = useState<typeof import("./PublicRoomDiscovery").PublicRoomDiscovery>();
  useEffect(() => {
    let current = true;
    function load() {
      void import("./PublicRoomDiscovery").then(({ PublicRoomDiscovery }) => {
        if (current) setDiscovery(() => PublicRoomDiscovery);
      }, () => {});
    }
    load();
    window.addEventListener("online", load);
    return () => {
      current = false;
      window.removeEventListener("online", load);
    };
  }, []);

  return <>
    <PublicGuestDataEntry hidden={available} />
    {Discovery && <Discovery available={available} setAvailable={setAvailable} />}
  </>;
}
