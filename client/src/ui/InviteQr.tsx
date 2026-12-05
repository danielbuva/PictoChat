import { encode } from "uqr";

export default function InviteQr({ url, open }: { url: string; open: boolean }) {
  // Four white modules around the code keep it readable over any console theme.
  const { data, size } = encode(url, { ecc: "M", border: 4 });
  const path = data.flatMap((row, y) => row.map((on, x) => on ? `M${x} ${y}h1v1h-1z` : "")).join("");
  return (
    <svg className="invite-qr shell-section" data-state={open ? "open" : "closed"} aria-hidden={!open}
      viewBox={`0 0 ${size} ${size}`} role="img" aria-label="QR code for this invitation link" shapeRendering="crispEdges">
      <path fill="#fff" d={`M0 0h${size}v${size}H0z`} />
      <path fill="#000" d={path} />
    </svg>
  );
}
