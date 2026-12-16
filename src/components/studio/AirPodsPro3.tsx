import { Block, Oval } from "./GenericHeadphones";
export default function AirPodsPro3() {
  return (
    <group rotation={[0.1, -0.24, 0]}>
      <Block
        at={[0, -0.84, 0]}
        size={[2.66, 1.16, 1.26]}
        color="#f9f9fa"
        r={0.51}
      />
      <Block at={[0, -0.395, 0]} size={[2.638, 0.16, 1.245]} color="#b8bdc8" />
      <Block
        at={[0, -0.195, 0]}
        size={[2.65, 0.34, 1.26]}
        r={0.17}
        color="#f5f7f9"
      />
      <Oval
        at={[0, -0.66, 0.636]}
        size={[0.036, 0.036, 0.012]}
        color="#33b66c"
      />
      {[-1, 1].map((s) => (
        <group
          key={s}
          position={[s * 0.64, 0.98, 0]}
          rotation={[0.3, -s * 0.48, s * 0.32]}
        >
          <Block
            at={[s * 0.23, -0.44, 0]}
            size={[0.32, 1.24, 0.34]}
            color="white"
            r={0.16}
          />
          <Oval
            at={[s * 0.23, -1.03, 0]}
            size={[0.113, 0.06, 0.115]}
            color="#999fa9"
            metal={0.86}
          />
          <Oval at={[0, 0, 0]} size={[0.47, 0.44, 0.46]} color="#fdfdff" />
          <Oval
            at={[-0.4 * s, -0.12, 0]}
            size={[0.28, 0.275, 0.3]}
            color="#eceff5"
          />
          <Oval
            at={[s * 0.11, 0.09, 0.44]}
            size={[0.145, 0.049, 0.026]}
            color="#11151c"
          />
          <Oval
            at={[s * 0.24, -0.51, 0.17]}
            size={[0.038, 0.082, 0.008]}
            color="#191d24"
          />
        </group>
      ))}
    </group>
  );
}
