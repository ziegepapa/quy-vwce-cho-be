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
  const tokens = [];
  const ast = parse(code, { ecmaVersion: "latest", sourceType: "module", onToken: tokens });
  // Upstream wraps testing globals in a static conditional. Traverse statements,
  // but leave the enclosing condition and every unrelated statement intact.
  const nodes = [];
  function visit(node) {
    if (!node || typeof node !== "object") return;
    if (node.type) nodes.push(node);
    for (const value of Object.values(node)) {
      if (Array.isArray(value)) value.forEach(visit);
      else if (value && typeof value === "object") visit(value);
    }
  }
  visit(ast);
  const spans = [];
  for (const name of names) {
    const uses = tokens.filter(token => token.value === name);
    const statements = nodes.filter(node => {
      const a = node.type === "ExpressionStatement" && node.expression;
      return a && a.type === "AssignmentExpression" && a.operator === "=" &&
        a.left.type === "MemberExpression" && !a.left.computed &&
        a.left.object.type === "Identifier" && a.left.object.name === "globalThis" &&
        a.left.property.type === "Identifier" && a.left.property.name === name;
    });
    if (statements.length !== 1 || uses.length !== 1)
      throw new Error("PDF module-only guard: unexpected global use " + name + " (" + statements.length + " assignments, " + uses.length + " references)");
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
    code = code.slice(0,start) + "void 0;\n" + code.slice(end);
  }
  return code;
}

// This is a private text-only adapter, not a PDF viewer. PDFPageProxy.render
// is an external canvas API; the pinned upstream display/api.js uses
// InternalRenderTask only in render() and inside that class itself.
// Keep all document/worker, text extraction (including XFA), font, annotation,
// cleanup and error handling paths intact. Never modify the worker bundle.
export function stripUnusedPdfCanvasEntry(code) {
  const tokens = [];
  const ast = parse(code, { ecmaVersion: "latest", sourceType: "module", onToken: tokens });
  const classes = ast.body.filter(n=>n.type==="ClassDeclaration");
  const pages=classes.filter(n=>n.id?.name==="PDFPageProxy");
  const tasks=classes.filter(n=>n.id?.name==="InternalRenderTask");
  if(pages.length!==1||tasks.length!==1)throw new Error("PDF text-only guard: upstream class shape changed");
  const methods=pages[0].body.body.filter(n=>n.type==="MethodDefinition"&&!n.static&&!n.computed&&n.key.name==="render");
  if(methods.length!==1)throw new Error("PDF text-only guard: render entry changed");
  const method=methods[0], task=tasks[0];
  const inRange=(tok,node)=>tok.start>=node.start&&tok.end<=node.end;
  const refs=tokens.filter(t=>t.type.label==="name"&&t.value==="InternalRenderTask");
  if(!refs.some(t=>inRange(t,method))||refs.some(t=>!inRange(t,method)&&!inRange(t,task)))
    throw new Error("PDF text-only guard: renderer has other callers");
  if(!pages[0].body.body.some(n=>n.type==="MethodDefinition"&&n.key.name==="getTextContent")||
     !pages[0].body.body.some(n=>n.type==="MethodDefinition"&&n.key.name==="cleanup"))
    throw new Error("PDF text-only guard: text/cleanup API changed");
  // Retain a fail-loud method if a future app feature unexpectedly calls it;
  // no canvas API is exposed by readPdf.ts or used by the PWA.
  return code.slice(0,method.start)+'render(){throw new Error("Canvas rendering is not part of the private text-only adapter");}'+code.slice(method.end);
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
      return {code: stripUnusedPdfCanvasEntry(stripUnusedPdfGlobals(code)), map: null};
    },
    buildEnd(error) {
      if (!error && !transformed) throw new Error("PDF module-only transform did not run");
    },
  };
}
