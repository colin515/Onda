import { useEffect, useState } from "react";
import { AudioLines } from "lucide-react";
export function RadialOverlay() {
  const [{ items, index }, draw] = useState({
    items: [] as string[],
    index: -1,
  });
  useEffect(() => {
    window.onda.draw((items, index) => draw({ items, index }));
  }, []);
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
