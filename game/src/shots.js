// Screenshot staging: ?shot=play|attack|goal|end (&seed=N) paints one
// deterministic scene from the game's own code, twice, then sets
// window.__shotReady so a screenshot tool knows the frame is settled.
// Never edited, composited or borrowed — a real render of this game.
import { createWorld } from './world.js';

export function stageShot(name, world, renderer, seed) {
  world.stageShot(name, seed);
  let painted = 0;
  function paint() {
    renderer.draw(world.state, 'play', shotUi(world));
    painted += 1;
    if (painted < 2) requestAnimationFrame(paint);
    else window.__shotReady = true;
  }
  requestAnimationFrame(paint);
}

function shotUi(world) {
  return {
    minute: world.displayedMinute(),
    difficultyLabel: world.state.diff.label,
    difficultyKey: world.difficultyKey,
    best: null,
  };
}

export { createWorld };
