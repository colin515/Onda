import { Canvas, useThree } from "@react-three/fiber";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { PMREMGenerator } from "three";
import { useEffect, Component, ReactNode } from "react";

import type { Model } from "../../store/useOndaStore";
import GenericHeadphones from "./GenericHeadphones";
import AirPodsPro3 from "./AirPodsPro3";
import NothingEarA from "./NothingEarA";
import JabraEvolve65 from "./JabraEvolve65";
const models = {
  nothing: NothingEarA,
  airpods: AirPodsPro3,
  jabra: JabraEvolve65,
  generic: GenericHeadphones,
};
function Rig({ model }: { model: Model }) {
  const { gl, camera, invalidate, scene } = useThree();
  useEffect(() => {
    const pm = new PMREMGenerator(gl),
      room = new RoomEnvironment(),
      env = pm.fromScene(room, 0.04);
    scene.environment = env.texture;
    scene.environmentIntensity = 0.73;
    const controls = new OrbitControls(camera, gl.domElement);
    controls.enablePan = false;
    controls.enableZoom = false;
    controls.addEventListener("change", () => invalidate());
    invalidate();
    return () => {
      controls.dispose();
      scene.environment = null;
      env.dispose();
      room.dispose();
      pm.dispose();
    };
  }, [gl, camera, scene, invalidate]);
  const Model = models[model];
  return (
    <>
      <directionalLight position={[4, 6, 5]} intensity={2.3} />
      <directionalLight position={[-4, 2, 3]} intensity={1.3} color="#cfdeff" />
      <directionalLight position={[1, 4, -5]} intensity={3.2} color="#e8f2ff" />
      <Model />
    </>
  );
}
function hasRenderer() {
  const canvas = document.createElement("canvas");
  const gl = canvas.getContext("webgl2");
  gl?.getExtension("WEBGL_lose_context")?.loseContext();
  return !!gl;
}
const canRender = hasRenderer();
class Fallback extends Component<{ children: ReactNode; model: Model }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return !canRender || this.state.failed ? (
      <img
        className="still"
        alt={this.props.model + " headset preview"}
        src={"./studio/" + this.props.model + ".webp"}
      />
    ) : (
      this.props.children
    );
  }
}
export default function StudioStage({
  model,
  anc,
}: {
  model: Model;
  anc: boolean;
}) {
  return (
    <div className="stage">
      {anc && (
        <div className="waves">
          <i />
          <i />
          <i />
        </div>
      )}
      <div className="shadow" />
      <Fallback model={model}>
        <Canvas
          frameloop="demand"
          camera={{ position: [0, 0, 6.6], fov: 34 }}
          dpr={[1, 2]}
          gl={{ alpha: true, antialias: true }}
        >
          <Rig model={model} />
        </Canvas>
      </Fallback>
    </div>
  );
}
