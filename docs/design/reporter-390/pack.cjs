"use strict";

// node pack.cjs <output.html>
const fs = require("node:fs");
const path = require("node:path");
const [, , output] = process.argv;
if (!output?.endsWith(".html")) throw Error("Expected output.html");
const read = rel => fs.readFileSync(path.resolve(__dirname, rel), "utf8");
const asset = (rel, type) => "data:image/" + type + ";base64," +
  fs.readFileSync(path.resolve(__dirname, rel)).toString("base64");
const safeJson = v => JSON.stringify(v).replaceAll("<", "\\u003c");

const imgs = Object.fromEntries(
  ["road.jpg", "crack.jpg", "repair.jpg"].map(name => ["../crew-390/" + name, asset("../crew-390/" + name, "jpeg")])
);
const sources = [];
const html = read("index.html")
  .replace(/<script src="([^"]+)" defer><\/script>/g, (_, file) => {
    let code = read(file);
    for (const k of Object.keys(imgs)) code = code.replaceAll(`"${k}"`, `previewAssets[${JSON.stringify(k)}]`);
    sources.push(code);
    return "";
  })
  .replace(/<link rel="stylesheet" href="([^"]+)">/g, (_, file) => {
    return "<style>" + read(file) + "</style>";
  });

const boot = "const previewAssets = " + safeJson(imgs) + ";";
const scripts = [boot, ...sources].map(s => "<script>\n" + s.replace(/<\/script/gi, "<\\/script") + "\n</script>").join("\n");
const logo = "../../../assets/logo_hoanghai_icon.png";
const result = html.replace("</body>", () => scripts + "\n</body>").replaceAll(logo, asset(logo, "png"));
fs.writeFileSync(output, result, { flag: "w" });
console.log(output, Buffer.byteLength(result), "bytes");
