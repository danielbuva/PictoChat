type FirmwareDraw = typeof import("./firmwareDraw");

let art: FirmwareDraw | undefined;
let pending: Promise<FirmwareDraw> | undefined;

export function currentFirmwareDraw() {
  return art;
}

/** Start fetching artwork under the boot ramp and reuse it across firmware apps. */
export function firmwareDraw(ready: () => void) {
  if (!art) {
    pending ??= import("./firmwareDraw");
    void pending.then((loaded) => {
      art = loaded;
      ready();
    }, () => { pending = undefined; });
  }
}
