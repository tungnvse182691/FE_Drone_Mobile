"use strict";

// node pack.cjs <existing Web node_modules> <output.html>
const fs = require("node:fs");
const path = require("node:path");
const [, , dependencies, output] = process.argv;
if (!dependencies || !output?.endsWith(".html")) throw Error("Expected node_modules path and output.html");
const modules = path.resolve(dependencies);
const gl = path.join(modules, "maplibre-gl");
const esbuild = require(path.join(modules, "esbuild"));
const read = name => fs.readFileSync(path.resolve(__dirname, name), "utf8");
const asset = (name, type) => "data:image/" + type + ";base64," +
  fs.readFileSync(path.resolve(__dirname, name)).toString("base64");
const safeJson = value => JSON.stringify(value).replaceAll("<", "\\u003c");
const bundle = (name, format) => esbuild.buildSync({
  tsconfigRaw: {}, entryPoints: [path.join(gl, "dist", name)], format, platform: "browser",
  bundle: true, minify: true, legalComments: "inline", write: false
}).outputFiles[0].text;
const library = [bundle("maplibre-gl.mjs", "esm"), bundle("maplibre-gl-worker.mjs", "iife")];
const logo = "../../../assets/logo_hoanghai_icon.png";
const images = Object.fromEntries(["road.jpg", "repair.jpg", "crack.jpg"].map(name => [name, asset(name, "jpeg")]));
const sources = [];
const html = read("index.html")
  .replace(/<script src="([\w.-]+)" defer><\/script>/g, (_, file) => {
    sources.push(read(file).replace(/"(road|repair|crack)\.jpg"/g, key => "previewAssets[" + key + "]")
      .replaceAll('import("./lib/maplibre-gl.mjs")', "loadPreviewMapLibre()"));
    return "";
  })
  .replace(/<link rel="stylesheet" href="([^"]+)">/g, (_, file) => {
    const css = read(file.startsWith("lib/") ? path.join(gl, "dist", path.basename(file)) : file);
    return "<style>" + css + "</style>";
  });
const boot = [
  "const previewAssets = " + safeJson(images) + ";",
  "const previewModules = " + safeJson(library) + ";",
  "let previewLibrary;",
  "function loadPreviewMapLibre() {",
  "  const blob = code => URL.createObjectURL(new Blob([code], {type:'text/javascript'}));",
  "  return previewLibrary ??= import(blob(previewModules[0])).then(gl => {",
  // The embedded IIFE needs a classic worker on file://. MapLibre recognizes the .cjs suffix.
  "    gl.setWorkerUrl(blob(previewModules[1]) + '#worker.cjs'); return gl;",
  "  });",
  "}"
].join("\n");
const scripts = [boot, ...sources].map(src => "<script>\n" + src.replace(/<\/script/gi, "<\\/script") + "\n</script>").join("\n");
const license = "<!--\n" + read(path.join(gl, "LICENSE.txt")).replaceAll("-->", "-- >") + "\n-->\n";
const result = html.replace("</body>", () => license + scripts + "\n</body>").replaceAll(logo, asset(logo, "png"));
fs.writeFileSync(output, result, {flag: "wx"});
console.log(output, Buffer.byteLength(result), "bytes");
