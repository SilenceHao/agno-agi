import { readdir, readFile, writeFile } from "node:fs/promises";
import { build } from "esbuild";

const outputDirectory = "../../static/admin/workflow-canvas";
const { metafile } = await build({
  entryPoints: ["editor.jsx"],
  bundle: true,
  format: "esm",
  minify: true,
  legalComments: "none",
  metafile: true,
  outfile: `${outputDirectory}/flow.js`,
  logLevel: "info",
});

// Some dependencies bundle their own dependencies and ship the notices separately.
const packages = new Set(["@dagrejs/graphlib"]);
for (const input of Object.keys(metafile.inputs)) {
  const match = input.match(/^node_modules\/((?:@[^/]+\/)?[^/]+)\//);
  if (match) packages.add(match[1]);
}
const notices = await Promise.all([...packages].sort().map(async (name) => {
  const directory = `node_modules/${name}`;
  const files = await readdir(directory);
  const licenseFile = files.find((file) => /^licen[cs]e(?:\.\w+)?$/i.test(file));
  if (!licenseFile) throw new Error(`Missing license file: ${name}`);
  const { version, license } = JSON.parse(await readFile(`${directory}/package.json`, "utf8"));
  const licenseText = await readFile(`${directory}/${licenseFile}`, "utf8");
  return `${name} ${version} (${license})\n${licenseText.trimEnd()}`;
}));
await writeFile(`${outputDirectory}/flow.js.LEGAL.txt`, `${notices.join("\n\n")}\n`, "utf8");
