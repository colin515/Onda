import type { ReactNode } from "react";
export function Group({
  title,
  children,
}: {
  title?: string;
  children: ReactNode;
}) {
  return (
    <section>
      {title && <h3>{title}</h3>}
      <div className="group">{children}</div>
    </section>
  );
}
export function Row({
  name,
  info,
  children,
}: {
  name: ReactNode;
  info?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="row">
      <div className="label">
        {name}
        {info && <p>{info}</p>}
      </div>
      {children}
    </div>
  );
}
export function Toggle({
  on,
  change,
  label,
  disabled,
}: {
  on: boolean;
  change: (v: boolean) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <button
      aria-label={label}
      role="switch"
      aria-checked={on}
      disabled={disabled}
      className={"switch " + (on ? "on" : "")}
      onClick={() => change(!on)}
    >
      <span />
    </button>
  );
}
