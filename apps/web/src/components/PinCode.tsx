/** 참여 번호를 한 자리씩 큰 칸에 보여 준다(QR 대신 말로 불러 주거나 화면에 띄운다). */
export function PinCode({ code, label = "참여 번호" }: { code: string; label?: string }) {
  const digits = code.split("");
  return (
    <div
      className="pincode"
      style={{ "--n": digits.length } as React.CSSProperties}
      role="img"
      aria-label={`${label} ${digits.join(" ")}`}
    >
      {digits.map((c, i) => (
        <span key={i} className="d">
          {c}
        </span>
      ))}
    </div>
  );
}

/** https://example.com → example.com (화면에 짧게 보여 줄 주소) */
export function siteHost(url: string): string {
  return url.replace(/^https?:\/\//, "");
}
