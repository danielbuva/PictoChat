import { lazy, Suspense, useState } from "react";

const Appeal = /* @__PURE__ */ lazy(() => import("./PublicAppeal").catch(() => ({
  default: () => <p role="alert">The appeal form could not load. Reload the page to try again.</p>,
})));

export function PublicAppealEntry({ credential, disabled }: { credential: string; disabled?: boolean }) {
  const [opened, setOpened] = useState(false);
  return <details className="public-guest-data public-appeal" onToggle={(event) => { if (event.currentTarget.open) setOpened(true); }}>
    <summary>Appeal a public room decision</summary>
    {opened && <Suspense fallback={<p role="status">Loading appeal form…</p>}>
      <Appeal key={credential} credential={credential} disabled={disabled} />
    </Suspense>}
  </details>;
}
