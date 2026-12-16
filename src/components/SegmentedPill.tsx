import { motion } from "framer-motion";
import { useId } from "react";
export function SegmentedPill({
  items,
  value,
  select,
}: {
  items: string[];
  value?: string;
  select: (v: string) => void;
}) {
  const id = useId();
  return (
    <div className="pill">
      {items.map((i) => (
        <button key={i} aria-pressed={i === value} onClick={() => select(i)}>
          {i === value && (
            <motion.span
              layoutId={id}
              transition={{ type: "spring", stiffness: 420, damping: 31 }}
            />
          )}
          <b>{i}</b>
        </button>
      ))}
    </div>
  );
}
