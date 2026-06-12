import { Engine } from './core/engine';
import { Input } from './core/input';
import { Terrain } from './world/terrain';
import { SkySystem } from './world/sky';
import { buildVegetation } from './world/vegetation';
import { PlayerControls } from './player/controls';

const engine = new Engine(document.getElementById('app')!);
const input = new Input(engine.renderer.domElement);

const terrain = new Terrain();
engine.scene.add(terrain.mesh);

const sky = new SkySystem(engine.scene);
buildVegetation(engine.scene, terrain);

const player = new PlayerControls(engine.camera, input, terrain);

engine.start((dt) => {
  player.update(dt);
  sky.update(player.position);
});
