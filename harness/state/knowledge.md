# Knowledge

Short, durable facts builders learned the hard way (gotchas, environment quirks, conventions that emerged). Keep under 150 lines; the planner consolidates it at each phase gate. Read before starting any task.

- Rapier compat must be initialised (`await RAPIER.init()`) before creating any world.
- Wrap every localStorage access in try/catch; artifacts and private windows can throw.
- Verification fails on any console error, so no console.error for expected situations (missing optional asset files are expected).
