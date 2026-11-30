interface Props {
  answers: string;
  n: number;
  /** 비교 대상: 다른 칸에 테두리 */
  other?: string | null;
  variant?: "code" | "mini";
  label?: string;
}

export function CodeStrip({ answers, n, other, variant = "code", label = "답 코드" }: Props) {
  return (
    <div
      className={variant}
      style={{ "--n": n } as React.CSSProperties}
      role="img"
      aria-label={`${label}: ${answers}`}
    >
      {Array.from({ length: n }, (_, i) => {
        const c = answers[i] ?? "";
        const diff = other && c && other[i] && other[i] !== c;
        return <i key={i} className={`${c}${diff ? " diff" : ""}`} />;
      })}
    </div>
  );
}
