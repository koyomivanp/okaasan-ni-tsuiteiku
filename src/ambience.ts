import * as THREE from "three";
import { carsAt, childPose, type Game, peopleAt, type Person, walkersAt } from "./play.ts";
import { caveStart } from "./route.ts";
import { sound } from "./sound.ts";
import { GHOSTS } from "./stages/cave.ts";

// ---- 調整用の数値 ----
// 車が横を通り過ぎた音が聞こえる、子どもから車線までの距離
const CAR_HEAR = 4;
// 人の足音が聞こえる距離
const STEP_HEAR = 2.5;
// 足音と足音のあいだを最低これだけ空ける（秒）。人が多くてもカチカチ鳴りっぱなしにしない
const STEP_GAP = 0.12;
// お化けの何歩手前で声が聞こえるか
const GHOST_HEAR = 4;

const right = new THREE.Vector3();

// Sounds of the world going by: cars passing, footsteps of people nearby, a ghost ahead in the cave.
export function createAmbience(camera: THREE.Camera) {
  // What each thing was doing last frame, by its index in its list.
  const last = { time: -1, step: -1, cars: [] as number[], people: [] as number[], walkers: [] as number[] };
  const ghostHeard = GHOSTS.map(() => false);

  const reset = () => {
    last.cars.length = 0;
    last.people.length = 0;
    last.walkers.length = 0;
    last.step = -1;
  };

  // How far left or right of the view a point is, for panning: -1 is the left edge, 1 the right.
  const panAt = (x: number, z: number): number => {
    camera.updateMatrixWorld();
    right.setFromMatrixColumn(camera.matrixWorld, 0);
    const dx = x - camera.position.x;
    const dz = z - camera.position.z;
    const side = (dx * right.x + dz * right.z) / Math.max(1, Math.hypot(dx, dz));
    return Math.max(-0.8, Math.min(0.8, side));
  };

  return {
    update(game: Game): void {
      if (game.phase !== "play" || game.time < last.time) reset();
      if (game.phase !== "play" || game.time === last.time) return;
      last.time = game.time;
      const kid = childPose(game);

      carsAt(game.time).forEach((car, index) => {
        const gap = car.x - kid.x;
        const before = last.cars[index];
        last.cars[index] = gap;
        // A wrap back to the far end of the lane is a jump, not a pass.
        if (before === undefined || Math.sign(before) === Math.sign(gap) || Math.abs(gap - before) > 2) return;
        const lane = Math.abs(car.z - kid.z);
        if (lane > CAR_HEAR) return;
        const travel = car.dir * car.speed * 0.3;
        sound.carPass(1 - lane / CAR_HEAR, car.kind === "bus" || car.kind === "truck", panAt(car.x - travel, car.z), panAt(car.x + travel, car.z));
      });

      // A footfall each time a leg swings through, half a stride.
      const steps: { near: number; run: boolean; pan: number }[] = [];
      const listen = (list: Person[], beats: number[]) =>
        list.forEach((person, index) => {
          const beat = Math.floor(person.stride / Math.PI);
          const before = beats[index];
          beats[index] = beat;
          if (before === undefined || beat === before || !person.visible || person.fade < 0.5) return;
          const away = Math.hypot(person.x - kid.x, person.z - kid.z);
          if (away > STEP_HEAR) return;
          steps.push({ near: (1 - away / STEP_HEAR) * person.fade, run: person.run, pan: panAt(person.x, person.z) });
        });
      listen(peopleAt(game.time, game.crowdAt), last.people);
      listen(walkersAt(game.time), last.walkers);
      // Only the nearest footfall this frame, and not too soon after the last one.
      const loudest = steps.reduce<(typeof steps)[number] | null>((best, step) => (!best || step.near > best.near ? step : best), null);
      if (loudest && game.time - last.step >= STEP_GAP) {
        last.step = game.time;
        sound.step(loudest.near, loudest.run, loudest.pan);
      }

      // Each ghost moans once as the chick comes up on it, and again after a retry sends it back.
      GHOSTS.forEach((ghost, index) => {
        const ahead = caveStart + ghost.at - game.childS;
        if (ahead > GHOST_HEAR + 1) ghostHeard[index] = false;
        else if (ahead > 0 && ahead < GHOST_HEAR && !ghostHeard[index]) {
          ghostHeard[index] = true;
          sound.ghost();
        }
      });
    },
  };
}
