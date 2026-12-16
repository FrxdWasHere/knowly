import { useEffect, useState } from "react";

/**
 * Renders an invite code as a QR code. The payload is the code itself —
 * any phone camera shows the 6 characters, and the friend types them into
 * "Add by invite code". No URL is encoded: there is no public join link
 * yet, and a QR that promises one would be a lie.
 *
 * Falls back to plain text when QR generation fails (e.g. an unusual
 * runtime without canvas support) — the code text is always shown next
 * to the QR anyway.
 */
export function InviteCodeQr({ code, size = 168 }: { code: string; size?: number }) {
  const [dataUrl, setDataUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setDataUrl(null);
    setFailed(false);
    import("qrcode").then(({ default: QRCode }) =>
      QRCode.toDataURL(code, {
        width: size,
        margin: 1,
        errorCorrectionLevel: "M",
        color: { dark: "#1a1a1a", light: "#ffffff" },
      })
        .then((url) => {
          if (!cancelled) setDataUrl(url);
        })
        .catch(() => {
          if (!cancelled) setFailed(true);
        }),
    );
    return () => {
      cancelled = true;
    };
  }, [code, size]);

  if (failed || !dataUrl) {
    return (
      <div
        className="panel-quiet grid place-items-center text-center"
        style={{ width: size, height: size }}
      >
        <p className="px-3 text-xs leading-5 text-muted-foreground">
          {failed
            ? "QR code couldn't be drawn — share the code as text instead."
            : "Drawing QR code…"}
        </p>
      </div>
    );
  }

  return (
    <img
      src={dataUrl}
      alt={`QR code for invite code ${code}`}
      width={size}
      height={size}
      className="rounded-2xl border border-border bg-white p-2 shadow-sheet"
    />
  );
}
