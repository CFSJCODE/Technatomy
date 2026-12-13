import { bldcScene } from "./bldc";
import { engineI4Scene } from "./engine-i4";
import { esp32Scene } from "./esp32";
import type { TechnatomySceneInput } from "../schema";

/** Cenas curadas (escritas à mão, não geradas por IA) usadas como demonstrações e testes de regressão. */
export const DEMO_SCENES: Record<string, TechnatomySceneInput> = {
  [bldcScene.id]: bldcScene,
  [engineI4Scene.id]: engineI4Scene,
  [esp32Scene.id]: esp32Scene,
};
export { bldcScene, engineI4Scene, esp32Scene };
