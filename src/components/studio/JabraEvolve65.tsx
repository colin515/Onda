import { Band, Oval, Tube, Block } from "./GenericHeadphones";
import { useState } from "react";
export default function JabraEvolve65() {
  const [up, rotate] = useState(false);
  return (
    <group rotation={[0.06, -0.64, -0.06]} scale={0.89} position={[0, 0.08, 0]}>
      <Band slim />
      {[-1, 1].map((s) => (
        <group
          key={s}
          position={[1.23 * s, -0.57, 0]}
          rotation={[0, 0, 0.2 * s]}
        >
          <Block
            size={[0.13, 0.97, 0.21]}
            at={[s * 0.096, 0.46, 0]}
            color="#272931"
          />
          <Oval at={[0, 0, 0]} size={[0.22, 0.65, 0.65]} color="#22242a" />
          <Oval
            at={[-0.24 * s, 0, 0]}
            size={[0.22, 0.68, 0.68]}
            color="#16181c"
          />
          <mesh position={[s * 0.145, 0, 0]} rotation={[0, 1.57, 0]}>
            <torusGeometry args={[0.47, 0.038, 16, 70]} />
            <meshStandardMaterial color="#ef302c" />
          </mesh>
          <Oval
            at={[0.21 * s, 0, 0]}
            size={[0.085, 0.4, 0.4]}
            color="#363944"
          />
          {s === 1 && (
            <group
              position={[0.32, 0, 0]}
              rotation={[up ? -1.42 : 0.38, 0, 0]}
              onClick={(e) => {
                e.stopPropagation();
                rotate(!up);
              }}
            >
              <Oval at={[0, 0, 0]} size={[0.06, 0.19, 0.19]} color="#111318" />
              <Tube
                points={[
                  [0, 0, 0],
                  [-0.03, 0, 0.69],
                  [-0.32, 0, 1.3],
                  [-0.95, 0, 1.82],
                ]}
                r={0.055}
                color="#292d32"
              />
              <Oval
                at={[-0.95, 0, 1.82]}
                size={[0.22, 0.101, 0.11]}
                rot={[0, 0.55, 0]}
                color="#17191e"
              />
            </group>
          )}
        </group>
      ))}
    </group>
  );
}
