import { readdir, readFile, writeFile } from "node:fs/promises";
import { build } from "esbuild";

for (const [entry, outputDirectory, filename] of [["editor.jsx", "../../static/admin/workflow-canvas", "flow.js"], ["permissions/app.jsx", "../../static/admin/permissions", "app.js"]]) {
  const { metafile } = await build({
    entryPoints: [entry],
    bundle: true,
    format: "esm",
    minify: true,
    legalComments: "none",
    metafile: true,
    outfile: `${outputDirectory}/${filename}`,
    logLevel: "info",
  });

  // Some dependencies bundle their own dependencies and ship the notices separately.
  const packages = new Set(entry === "editor.jsx" ? ["@dagrejs/graphlib"] : []);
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
  await writeFile(`${outputDirectory}/${filename}.LEGAL.txt`, `${notices.join("\n\n")}\n`, "utf8");

}
