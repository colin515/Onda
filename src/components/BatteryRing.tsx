import { Zap } from "lucide-react";
export function BatteryRing({
  label,
  cell,
}: {
  label: string;
  cell?: [number, boolean];
}) {
  const n = cell?.[0] ?? 0;
  return (
    <div className="battery">
      <div>
        <svg width="48" height="48" viewBox="0 0 48 48">
          <circle cx="24" cy="24" r="20" stroke="#ffffff26" />
          <circle
            cx="24"
            cy="24"
            r="20"
            stroke={n <= 15 ? "#ff6158" : "#efefef"}
            strokeLinecap={n ? "round" : "butt"}
            pathLength="100"
            strokeDasharray={n + " 100"}
          />
        </svg>
        {cell?.[1] ? (
          <Zap size={18} fill="#efefef" color="#efefef" />
        ) : (
          label[0]
        )}
      </div>
      <span>
        {label}
        <strong>{cell ? n + "%" : "—"}</strong>
      </span>
    </div>
  );
}
