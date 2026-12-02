import { parse } from "acorn";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);

// pdfjs-dist's generic ESM build also publishes a global viewer namespace.
// This app uses only named module imports and never loads the generic viewer.
// Removing those two assignments makes the bundler free to tree-shake the
// viewer/editor exports; all document/text extraction and worker code stays.
export function stripUnusedPdfGlobals(code) {
  const names = ["pdfjsLib", "_pdfjsTestingUtils"];
  const ast = parse(code, { ecmaVersion: "latest", sourceType: "module" });
  const spans = [];
  for (const name of names) {
    const uses = [...code.matchAll(new RegExp("\\b" + name + "\\b", "g"))];
    const statements = ast.body.filter(node => {
      const a = node.type === "ExpressionStatement" && node.expression;
      return a && a.type === "AssignmentExpression" && a.operator === "=" &&
        a.left.type === "MemberExpression" && !a.left.computed &&
        a.left.object.type === "Identifier" && a.left.object.name === "globalThis" &&
        a.left.property.type === "Identifier" && a.left.property.name === name;
    });
    if (statements.length !== 1 || uses.length !== 1)
      throw new Error("PDF module-only guard: unexpected global use " + name);
    const stmt = statements[0], rhs = stmt.expression.right;
    // Do not discard calls, getters, spread, computed keys or other effects.
    if (rhs.type !== "ObjectExpression" || rhs.properties.length === 0 ||
        rhs.properties.some(p => p.type !== "Property" || p.kind !== "init" ||
          p.computed || p.method || p.value.type !== "Identifier"))
      throw new Error("PDF module-only guard: unexpected namespace shape " + name);
    if (name === "pdfjsLib" && !rhs.properties.some(p => p.key.name === "getDocument"))
      throw new Error("PDF module-only guard: missing getDocument export");
    spans.push([stmt.start, stmt.end]);
  }
  for (const [start, end] of spans.sort((a,b) => b[0]-a[0])) {
    code = code.slice(0,start) + "\n" + code.slice(end);
  }
  return code;
}

export function pdfjsModuleOnly() {
  let transformed = false;
  return {
    name: "pdfjs-module-only",
    apply: "build",
    enforce: "pre",
    buildStart() {
      const installed = JSON.parse(readFileSync(require.resolve("pdfjs-dist/package.json"), "utf8"));
      if (installed.version !== "6.5.438")
        throw new Error("Review PDF.js module-only guard for version " + installed.version);
    },
    transform(code, id) {
      if (!id.replaceAll("\\","/").endsWith("/node_modules/pdfjs-dist/build/pdf.mjs")) return;
      transformed = true;
      return {code: stripUnusedPdfGlobals(code), map: null};
    },
    buildEnd(error) {
      if (!error && !transformed) throw new Error("PDF module-only transform did not run");
    },
  };
}
