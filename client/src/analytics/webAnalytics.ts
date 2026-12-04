import { ANALYTICS_ORIGIN, ANALYTICS_PATH } from "../../../shared/src/webAnalytics";

export function scheduleWebAnalytics() {
  if (location.origin !== ANALYTICS_ORIGIN || window !== window.top) return;
  const afterLoad = () => window.setTimeout(() => {
    if (!navigator.onLine) return;
    const frame = document.createElement("iframe");
    frame.setAttribute("sandbox", "allow-scripts");
    frame.referrerPolicy = "no-referrer";
    frame.hidden = true;
    frame.title = "Site visit analytics";
    frame.src = ANALYTICS_PATH;
    document.body.append(frame);
  }, 2_000);
  if (document.readyState === "complete") afterLoad();
  else window.addEventListener("load", afterLoad, { once: true });
}
