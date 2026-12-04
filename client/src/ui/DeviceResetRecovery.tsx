import { useEffect, useRef, useState } from "react";
import { PRODUCT_NAME } from "../brand";
import { eraseDeviceData } from "../device/erase";
import { completeDeviceReset } from "../device/reset";
import "./device-data.css";

export default function DeviceResetRecovery({ complete, canClear }: { complete(): void; canClear: boolean }) {
  const started = useRef(false);
  const [remaining, setRemaining] = useState<string[]>();
  const [finished, setFinished] = useState(false);

  async function clear() {
    setRemaining(undefined);
    const failed = await eraseDeviceData();
    if (failed.length) {
      setRemaining(failed);
      return;
    }
    try {
      completeDeviceReset();
      setFinished(true);
      complete();
    } catch {
      setRemaining(["the device reset record"]);
    }
  }

  useEffect(() => {
    if (!started.current) {
      started.current = true;
      if (canClear) void clear();
      else setRemaining(["device storage"]);
    }
  }, []);

  return (
    <main className="device-data device-reset-recovery">
      <h1>Erase device data</h1>
      {finished ? (
        <>
          <p role="status">Device data erased.</p>
          <a href={import.meta.env.BASE_URL}>Open {PRODUCT_NAME}</a>
        </>
      ) : remaining ? (
        <>
          <p role="alert">Couldn’t erase {remaining.join(", ")}.</p>
          <p>{canClear ? `Close any other ${PRODUCT_NAME} tabs and try again.` : "This browser can’t lock device data for safe erasure."}</p>
          {canClear && <button type="button" onClick={() => void clear()}>Retry erasure</button>}
        </>
      ) : <p role="status">Erasing device data…</p>}
    </main>
  );
}
