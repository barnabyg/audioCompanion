import { packager } from "@electron/packager";

await packager({
  dir: ".",
  name: "audioCompanion",
  platform: "win32",
  arch: "x64",
  out: "out",
  overwrite: true,
  asar: false,
  prune: true,
  ignore: (path) =>
    path !== "" &&
    path !== "/package.json" &&
    (path === "/node_modules/.bin" ||
      path === "/node_modules/.package-lock.json" ||
      !/^\/(?:dist|ui|fixtures|node_modules)(?:\/|$)/.test(path)),
});
