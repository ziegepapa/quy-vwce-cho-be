import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { stripUnusedPdfGlobals } from "./pdfjs-module-only.mjs";
const require=createRequire(import.meta.url);
const fixture="const getDocument=()=>1; const HighlightOutliner=class{}; globalThis._pdfjsTestingUtils={HighlightOutliner}; globalThis.pdfjsLib={getDocument,HighlightOutliner}; export {getDocument};";
test("PDF module-only transform removes only unused global namespace assignments",()=>{
  const result=stripUnusedPdfGlobals(fixture);
  assert.match(result,/export \{getDocument\}/);
  assert.doesNotMatch(result,/globalThis/);
  assert.throws(()=>stripUnusedPdfGlobals(fixture+"console.log(globalThis.pdfjsLib)"),/unexpected global use/);
  assert.throws(()=>stripUnusedPdfGlobals(fixture.replace("{getDocument,HighlightOutliner}","{getDocument:call()}")),/namespace shape/);
});
test("locked PDF.js actual module satisfies strict global-only guard",()=>{
  const original=readFileSync(require.resolve("pdfjs-dist/build/pdf.mjs"),"utf8");
  const result=stripUnusedPdfGlobals(original);
  assert.ok(result.length<original.length);
  assert.doesNotMatch(result,/\b(?:pdfjsLib|_pdfjsTestingUtils)\b/);
  assert.match(result,/getDocument/);
});
