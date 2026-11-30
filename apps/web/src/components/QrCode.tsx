import QRCode from "qrcode";
import { useMemo } from "react";

/** qrcode 패키지로 모듈을 계산해 React SVG로 그린다(innerHTML을 쓰지 않는다). */
export function QrCode({ text, label = "참여 링크 QR 코드" }: { text: string; label?: string }) {
  const { size, d } = useMemo(() => {
    const qr = QRCode.create(text, { errorCorrectionLevel: "M" });
    const size = qr.modules.size;
    let d = "";
    for (let r = 0; r < size; r++)
      for (let c = 0; c < size; c++) if (qr.modules.get(r, c)) d += `M${c} ${r}h1v1h-1z`;
    return { size, d };
  }, [text]);
  return (
    <div className="qr">
      <svg
        viewBox={`-2 -2 ${size + 4} ${size + 4}`}
        role="img"
        aria-label={label}
        shapeRendering="crispEdges"
      >
        <rect x={-2} y={-2} width={size + 4} height={size + 4} fill="#fff" />
        <path d={d} fill="#17152E" />
      </svg>
    </div>
  );
}
