import { Block, Oval } from "./GenericHeadphones";
export default function NothingEarA() {
  return (
    <group rotation={[0.31, 0.27, 0]}>
      <Block
        at={[0, -1, 0]}
        size={[3.28, 0.79, 1.82]}
        r={0.37}
        color="#26282e"
      />
      <Block
        at={[0, -0.71, 0]}
        size={[3.33, 0.375, 1.87]}
        r={0.18}
        color="#c0c6cf"
        alpha={0.34}
      />
      <Block
        at={[0, -0.92, 0.925]}
        size={[0.57, 0.058, 0.027]}
        color="#ffda22"
      />
      {[-1, 1].map((s) => (
        <group
          key={s}
          position={[0.82 * s, 0.97, 0]}
          rotation={[0.24, 0.35 * s, s * -0.31]}
        >
          <Oval
            at={[0, 0, 0]}
            size={[0.48, 0.45, 0.42]}
            color="#161719"
            metal={0.4}
          />
          <Oval
            at={[-s * 0.465, -0.086, 0]}
            size={[0.26, 0.28, 0.3]}
            color="#23252b"
          />
          <Block
            at={[0.18 * s, -0.6, 0.25]}
            size={[0.41, 1.39, 0.32]}
            r={0.16}
            color="#18191d"
          />
          <Block
            at={[0.18 * s, -0.6, 0.29]}
            size={[0.46, 1.43, 0.39]}
            r={0.19}
            color="#c5def6"
            alpha={0.24}
          />
          <Oval
            at={[0.18 * s, -0.11, 0.43]}
            size={[0.146, 0.146, 0.025]}
            color="#474d58"
            metal={0.8}
          />
          <Oval
            at={[0.18 * s, -1.1, 0.421]}
            size={[0.084, 0.084, 0.026]}
            color={s === 1 ? "#f43629" : "#fafafa"}
          />
          {Array.from({ length: 9 }, (_, i) => (
            <Block
              key={i}
              at={[0.18 * s, -0.37 - i * 0.057, 0.415]}
              size={[0.122, 0.017, 0.01]}
              color="#a0a1a6"
            />
          ))}
        </group>
      ))}
    </group>
  );
}
