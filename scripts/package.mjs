import { packager } from "@electron/packager";

await packager({
  dir: ".",
  name: "audioCompanion",
  platform: "win32",
  arch: "x64",
  out: "out",
  overwrite: true,
  asar: false,
  prune: false,
  // This local player has no external runtime modules. Only its executable
  // scripts, desktop UI and listening fixtures belong in the distribution.
  ignore: (path) =>
    path !== "" &&
    path !== "/package.json" &&
    !/^\/(?:dist|ui|fixtures)(?:\/|$)/.test(path),
});
