/**
 * Reads a JSON list of cases (argv[3]) and runs each through the Markdown editor's modules in
 * src/js (argv[2]) as the editor runs them, without a browser: the markdown-it parser with and
 * without the template syntax of the case, the highlighting with the tags as plain text, the
 * section check, the math for KaTeX, the shared template module and, for a case with examples,
 * the example view (md-examples.js). Prints one JSON result per case for template_test.py.
 */
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

const scriptFolder = resolve(process.argv[2]);
const cases = JSON.parse(readFileSync(process.argv[3], 'utf8'));
const vendorFolder = join(scriptFolder, '..', 'vendor');
const require = createRequire(import.meta.url);
globalThis.window = {
    markdownit: require(join(vendorFolder, 'markdown-it', 'markdown-it.min.js')),
    markdownitFootnote: require(join(vendorFolder, 'markdown-it', 'markdown-it-footnote.min.js')),
};
const katex = require(join(vendorFolder, 'katex', 'katex.min.js'));
const { createParser } = await loadModule('markdown-parser.js');
const { highlight } = await loadModule('markdown-highlight.js');
const { isSectionLine } = await loadModule('markdown-template.js');
const template = await loadModule('template-tags.js');
const { createTemplateExamples } = await loadModule('template-examples.js');
const { getCodeOffsetByViewOffset, getCopiedCodeRange } = await loadModule('template-expansion.js');
const markdownExamples = await loadModule('md-examples.js');

/**
 * Loads a module of the editor by its file name.
 * @param {string} fileName - the file in src/js, e.g. "markdown-parser.js".
 * @returns {Promise<object>} the module's exports.
 */
function loadModule(fileName) {
    return import(pathToFileURL(join(scriptFolder, fileName)).href);
}

/**
 * One case of template_test.py.
 * @typedef {object} TemplateCase
 * @property {string} code - the Markdown code.
 * @property {?string} template - the template syntax, or null for plain Markdown.
 * @property {string[]} [lines] - lines to ask isSectionLine about.
 * @property {object} [examples] - the page's template message for the example view.
 * @property {string[]} [addresses] - addresses to ask the example view's check about.
 * @property {string[]} [words] - words of the code to look up in the filled text and lead back through the map.
 */

/**
 * Returns the offsets of the line starts of a text.
 * @param {string} code - the text.
 * @returns {number[]} 0 and the offset after each line break.
 */
function getLineStarts(code) {
    const starts = [0];
    for (let i = code.indexOf('\n'); i >= 0; i = code.indexOf('\n', i + 1)) starts.push(i + 1);
    return starts;
}

/**
 * Renders code with a parser as the preview's renderer does (markdown.js render), without the DOM steps.
 * @param {object} parser - the markdown-it instance.
 * @param {string} code - the code.
 * @param {?object} syntax - the template syntax, or null.
 * @returns {{html: string, env: object}} the HTML and the filled render environment.
 */
function renderHtml(parser, code, syntax) {
    const env = { code, starts: getLineStarts(code), math: [], outline: [], links: [], images: [], fences: [], tables: [], templateSyntax: syntax };
    return { html: parser.render(code, env), env };
}

/**
 * Tells whether KaTeX reads a formula.
 * @param {string} tex - the formula.
 * @returns {boolean} true when it renders without an error.
 */
function isKatexReadable(tex) {
    try { katex.renderToString(tex, { throwOnError: true, strict: 'ignore' }); return true; } catch (e) { return false; }
}

/**
 * Returns the size a picture's header names, as the browser's decoder would for a valid picture.
 * @param {Uint8Array} bytes - the picture's bytes.
 * @returns {Promise<{width: number, height: number}>} the size of a PNG from its header.
 */
async function readPngSize(bytes) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    return { width: view.getUint32(16), height: view.getUint32(20) };
}

/**
 * Builds the example view of a case: the places of the tags, the filled text, the HTML the plain
 * parser renders of it, the check of addresses and where words of the code are found through the map.
 * @param {TemplateCase} testCase - the code, the template syntax and the examples.
 * @param {object} syntax - the template syntax.
 * @returns {Promise<object>} the places of the fills, the text (marks of fills as "^"), the HTML, the pictures' names, the addresses that load and the words.
 */
async function buildExampleView(testCase, syntax) {
    const examples = await createTemplateExamples(testCase.examples, { decodePicture: readPngSize });
    const view = markdownExamples.buildMarkdownView(testCase.code, syntax, examples);
    const places = markdownExamples.getFillPlaces(testCase.code, syntax, examples);
    const references = markdownExamples.createReferenceCheck(testCase.code, syntax, view);
    const tagEnds = new Map(template.getTemplateTags(testCase.code, syntax).map(tag => [tag.start, tag.end]));
    return {
        places: places.map(item => [testCase.code.slice(item.codeStart, tagEnds.get(item.codeStart)), item.place.kind, item.place.inTable]),
        text: view.text.replaceAll('\uE000', '^'),
        html: renderHtml(createParser(), view.text, null).html.replaceAll('\uE000', '').replaceAll('%EE%80%80', ''),
        pictures: [...view.pictures.keys()].map(name => [name, references.getExamplePicture(name)?.slice(0, 22) ?? null]),
        addresses: (testCase.addresses || []).map(address => references.isLoadable(address)),
        words: (testCase.words || []).map(word => {
            const at = view.text.indexOf(word);
            return { code: getCodeOffsetByViewOffset(view.map, at), copied: getCopiedCodeRange(view.map, at, at + word.length) };
        }),
        math: (view.text.match(/\$[^$\n]+\$/g) || []).map(tex => isKatexReadable(tex.slice(1, -1))),
    };
}

/**
 * Builds the result of one case: what the editor makes of its code with its template syntax.
 * @param {TemplateCase} testCase - the code and the template syntax.
 * @returns {Promise<object>} the HTML, the problems, the highlighted HTML, the tags, the math and the example view.
 */
async function buildCaseResult(testCase) {
    const syntax = template.getTemplateSyntax(testCase.template);
    const { html, env } = renderHtml(createParser(syntax), testCase.code, syntax);
    const plain = renderHtml(createParser(), testCase.code, null);
    const neutral = syntax ? template.convertTemplateTagsToLetters(testCase.code, syntax) : testCase.code;
    return {
        html,
        plainHtml: plain.html,
        sectionProblems: syntax ? template.checkTemplateSections(testCase.code, syntax) : [],
        tags: syntax ? template.getTemplateTags(testCase.code, syntax).map(tag => ({ ...tag, text: testCase.code.slice(tag.start, tag.end) })) : [],
        highlighted: syntax ? template.buildHighlightWithTemplateTags(highlight(neutral), syntax, testCase.code) : highlight(testCase.code),
        plainHighlighted: highlight(testCase.code),
        outline: env.outline.map(entry => entry.title),
        math: env.math.map(math => ({ tex: math.tex, readable: isKatexReadable(template.escapeTemplateTagsAsKatexText(math.tex, syntax)), readableAsWritten: isKatexReadable(math.tex) })),
        sectionLines: syntax ? (testCase.lines || []).map(line => isSectionLine(line, syntax)) : [],
        example: syntax && testCase.examples ? await buildExampleView(testCase, syntax) : null,
    };
}

console.log(JSON.stringify(await Promise.all(cases.map(buildCaseResult))));
