import { CatmullRomCurve3, Vector3 } from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { useMemo } from "react";
export type V = [number, number, number];
export function Block({
  at,
  size,
  color,
  r = 0.08,
  metal = 0.2,
  rot = [0, 0, 0],
  alpha = 1,
}: {
  at: V;
  size: V;
  color: string;
  r?: number;
  metal?: number;
  rot?: V;
  alpha?: number;
}) {
  const geo = useMemo(
    () => new RoundedBoxGeometry(...size, 5, r),
    [...size, r],
  );
  return (
    <mesh position={at} rotation={rot} geometry={geo}>
      <meshStandardMaterial
        color={color}
        metalness={metal}
        roughness={0.33}
        transparent={alpha < 1}
        opacity={alpha}
      />
    </mesh>
  );
}
export function Oval({
  at,
  size,
  color,
  metal = 0,
  rot = [0, 0, 0],
}: {
  at: V;
  size: V;
  color: string;
  metal?: number;
  rot?: V;
}) {
  return (
    <mesh position={at} scale={size} rotation={rot}>
      <sphereGeometry args={[1, 48, 32]} />
      <meshStandardMaterial color={color} metalness={metal} roughness={0.33} />
    </mesh>
  );
}
export function Tube({
  points,
  r,
  color,
  metal = 0,
}: {
  points: V[];
  r: number;
  color: string;
  metal?: number;
}) {
  const curve = new CatmullRomCurve3(points.map((p) => new Vector3(...p)));
  return (
    <mesh>
      <tubeGeometry args={[curve, 64, r, 20, false]} />
      <meshStandardMaterial color={color} metalness={metal} roughness={0.4} />
    </mesh>
  );
}
export function Band({ slim = false }: { slim?: boolean }) {
  const arc = (a: number): V[] =>
    Array.from({ length: 33 }, (_, i) => [
      Math.cos((i * Math.PI) / 32) * a,
      Math.sin((i * Math.PI) / 32) * a + 0.03,
      0,
    ]);
  return (
    <group scale={[1, 1, slim ? 1.6 : 2.1]}>
      <Tube
        points={arc(1.37)}
        color="#8b95a5"
        r={slim ? 0.048 : 0.075}
        metal={0.85}
      />
      <Tube
        points={arc(1.37).slice(4, 29)}
        color="#20232b"
        r={slim ? 0.08 : 0.143}
      />
      <Tube
        points={arc(1.28).slice(5, 28)}
        color="#151820"
        r={slim ? 0.07 : 0.115}
      />
    </group>
  );
}
export default function GenericHeadphones() {
  return (
    <group rotation={[0.1, 0.48, -0.09]}>
      <Band />
      {[-1, 1].map((s) => (
        <group
          key={s}
          position={[s * 1.14, -0.67, 0]}
          rotation={[0, s * -0.18, s * 0.18]}
        >
          <Block
            at={[s * 0.21, 0.51, 0]}
            size={[0.14, 0.76, 0.21]}
            r={0.07}
            color="#858b97"
            metal={0.88}
          />
          <Block
            at={[0, 0, 0]}
            size={[0.49, 1.57, 1.26]}
            r={0.245}
            color="#353a44"
            metal={0.64}
          />
          <Block
            at={[s * 0.15, 0, 0]}
            size={[0.27, 1.44, 1.16]}
            r={0.135}
            color="#262a32"
            metal={0.6}
          />
          <Block
            at={[s * 0.183, 0, 0]}
            size={[0.24, 1.395, 1.11]}
            r={0.12}
            color="#4a505a"
            metal={0.57}
          />
          <Oval
            at={[-s * 0.23, 0, 0]}
            size={[0.13, 0.715, 0.58]}
            color="#101219"
          />
          <mesh
            position={[-s * 0.32, 0, 0]}
            rotation={[0, Math.PI / 2, 0]}
            scale={[0.91, 1.18, 1.23]}
          >
            <torusGeometry args={[0.478, 0.173, 40, 90]} />
            <meshStandardMaterial color="#202229" roughness={0.82} />
          </mesh>
          {[-2, -1, 0, 1, 2].map((i) => (
            <Block
              key={i}
              at={[s * 0.307, 0, i * 0.054]}
              size={[0.013, [0.095, 0.21, 0.31, 0.17, 0.11][i + 2], 0.029]}
              color="#b5bdcb"
              metal={0.8}
            />
          ))}
          <Block
            at={[s * 0.14, 0.29, 0.585]}
            size={[0.11, 0.23, 0.052]}
            color="#171a21"
          />
          <Oval
            at={[s * 0.15, -0.2, 0.589]}
            size={[0.022, 0.022, 0.014]}
            color="#67eebe"
          />
        </group>
      ))}
    </group>
  );
}
