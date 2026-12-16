import { useEffect, useState } from "react";
import { AudioLines } from "lucide-react";

export function Wheel({ items, index }: { items: string[]; index: number }) {
  return (
    <div className="wheel">
      <AudioLines size={30} />
      {items.map((a, i) => (
        <div
          key={i}
          className={i === index ? "lit" : ""}
          style={{
            transform:
              "translate(" +
              Math.sin((i * Math.PI) / 4) * 130 +
              "px," +
              -Math.cos((i * Math.PI) / 4) * 130 +
              "px)",
          }}
        >
          {a}
        </div>
      ))}
    </div>
  );
}

export function WheelPreview({
  items,
  close,
}: {
  items: string[];
  close: () => void;
}) {
  const [index, highlight] = useState(-1);
  useEffect(() => {
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [close]);
  return (
    <div className="scrim" onClick={close}>
      <div
        role="dialog"
        aria-label="Gesture wheel preview"
        className="preview"
        onClick={(e) => e.stopPropagation()}
      >
        <h3>Gesture wheel preview</h3>
        <p>
          Move the pointer to highlight a shortcut. Actions stay off in preview.
        </p>
        <div
          className="practice"
          onPointerLeave={() => highlight(-1)}
          onPointerMove={(e) => {
            const bounds = e.currentTarget.getBoundingClientRect();
            const x = e.clientX - bounds.left - bounds.width / 2,
              y = e.clientY - bounds.top - bounds.height / 2;
            highlight(
              Math.hypot(x, y) < 24
                ? -1
                : (Math.round((Math.atan2(x, -y) * 4) / Math.PI) + 8) % 8,
            );
          }}
        >
          <Wheel items={items} index={index} />
        </div>
        <button className="primary" autoFocus onClick={close}>
          Done
        </button>
      </div>
    </div>
  );
}

export function RadialOverlay() {
  const [{ items, index }, draw] = useState({
    items: [] as string[],
    index: -1,
  });
  useEffect(() => {
    window.onda.draw((items, index) => draw({ items, index }));
  }, []);
  return <Wheel items={items} index={index} />;
}
