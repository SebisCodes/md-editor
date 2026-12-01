/**
 * Markdown -> HTML for the preview, with the places in the code and the problems.
 *
 * render() runs these steps:
 *   1. parse the code with markdown-it (markdown-parser.js), which writes the places in the
 *      code and collects the outline, math, #links, pictures, code blocks and tables;
 *   2. put the HTML into the inert content of a <template> and clean its raw HTML
 *      (html-clean.js): nothing loads or runs before it is clean;
 *   3. typeset the math with KaTeX; a formula KaTeX cannot read is listed and shown in red;
 *   4. show the document's own pictures by their relative names and frame the missing ones; an
 *      outside picture address that holds a template placeholder (with a template syntax every
 *      such address) shows as a placeholder picture and loads nothing; for the example view of a
 *      template (`references`), an address that does not stand in the code as written shows an
 *      example picture or a picture of the document, else a placeholder picture, and a link or
 *      style address of that kind is held back;
 *      a link whose address holds a placeholder leads to "#" in every view;
 *   5. list links to #anchors that are not there, code blocks that are never closed, and the
 *      problems of markdown-checks.js (raw HTML, tables, links and math left as text, headings
 *      without space), each with its range in the code;
 *   6. with a template syntax (?template=), list the placeholder errors; the tags show as their
 *      text, and a picture or #anchor that holds a placeholder is filled in later;
 *   7. return the page, the outline, the problems in code order and the number of words.
 *
 * highlight() (markdown-highlight.js) colors the code; the stability test imports it
 * from this file.
 */

import { createParser } from './markdown-parser.js?v=5';
import { removeUnsafeHtml } from './html-clean.js?v=5';
import { getLineOffset, ID_PREFIX } from './markdown-places.js?v=4';
import { hasTemplatePlaceholder, buildTemplatePicture, checkTemplateSections, escapeTemplateTagsAsKatexText } from './template-tags.js?v=2';
import { addMarkdownProblems } from './markdown-checks.js?v=1';

export { highlight } from './markdown-highlight.js?v=4';

/** The parsers by the name of their template syntax ("" for plain Markdown), each made once. */
const parsers = new Map();
/** The blocks the example view of a template tells apart, by their token type. */
const MARKDOWN_BLOCKS = { fence: 'block-code', code_block: 'block-code', math_block: 'math', html_block: 'html', table_open: 'table' };
/** A declaration of an inline style that loads an address. */
const STYLE_ADDRESS = /url\s*\(\s*(?:"([^"]*)"|'([^']*)'|([^'")\s]*))\s*\)/gi;

/**
 * The environment markdown-it fills while it parses (markdown-parser.js).
 * @typedef {object} RenderEnvironment
 * @property {string} code - the code.
 * @property {number[]} starts - the offsets of the line starts.
 * @property {Array<{tex: string, display: boolean, pos: number}>} math - the formulas in order.
 * @property {import('./state.js').OutlineEntry[]} outline - the headings.
 * @property {Array<{href: string, pos: number}>} links - the links to #anchors.
 * @property {Array<{src: string, pos: number}>} images - the pictures written as ![…](…).
 * @property {object[]} fences - the fenced code blocks.
 * @property {object[]} tables - the tables.
 * @property {number[]} [unclosedMath] - the lines of $$ that are never closed.
 * @property {Array<{a: number, b: number}>} htmlPieces - the raw HTML in the code (blocks line by line, inline tags).
 * @property {Array<{a: number, b: number}>} textRuns - the runs of plain text that stand in the code as written.
 * @property {Object<string, object>} [references] - the reference definitions by label (markdown-it fills it).
 * @property {?import('./template-tags.js').TemplateSyntax} templateSyntax - the syntax of template placeholders, or null.
 */

/**
 * Returns the parser of a template syntax, made the first time it is needed. A query that fills a cache.
 * @param {?import('./template-tags.js').TemplateSyntax} templateSyntax - the template syntax, or null.
 * @returns {object} the markdown-it instance.
 */
function getParser(templateSyntax) {
    const key = templateSyntax ? templateSyntax.name : '';
    if (!parsers.has(key)) parsers.set(key, createParser(templateSyntax));
    return parsers.get(key);
}

/**
 * A block of the code the example view of a template tells apart.
 * @typedef {object} MarkdownBlock
 * @property {string} kind - "block-code" (a code block), "math" (a math block), "html" (a raw HTML block) or "table".
 * @property {number} from - its first line, 0-based.
 * @property {number} to - the line after it.
 */

/**
 * Returns the code blocks, math blocks, raw HTML blocks and tables of plain Markdown, as the
 * parser reads them.
 * @param {string} code - the Markdown.
 * @returns {MarkdownBlock[]} the blocks in the order of the code.
 */
export function getMarkdownBlocks(code) {
    const env = createEnvironment(code, null);
    return getParser(null).parse(code, env)
        .filter(token => token.map && MARKDOWN_BLOCKS[token.type])
        .map(token => ({ kind: MARKDOWN_BLOCKS[token.type], from: token.map[0], to: token.map[1] }));
}

/**
 * Creates the empty render environment of a code.
 * @param {string} code - the Markdown.
 * @param {?import('./template-tags.js').TemplateSyntax} templateSyntax - the template syntax, or null.
 * @returns {RenderEnvironment} the environment markdown-it fills.
 */
function createEnvironment(code, templateSyntax) {
    return { code, starts: getLineStarts(code), math: [], outline: [], links: [], images: [], fences: [], tables: [], htmlPieces: [], textRuns: [], templateSyntax };
}

/**
 * Returns the offsets of the line starts of a text.
 * @param {string} code - the text.
 * @returns {number[]} 0 and the offset after each line break.
 */
export function getLineStarts(code) {
    const starts = [0];
    for (let i = code.indexOf('\n'); i >= 0; i = code.indexOf('\n', i + 1)) starts.push(i + 1);
    return starts;
}

/**
 * Tells whether an address points outside the document (a scheme or //).
 * @param {string} source - the address.
 * @returns {boolean} true for an outside address.
 */
export function isOutsideAddress(source) {
    return /^([a-z][a-z0-9+.-]*:|\/\/)/i.test(source);
}

/**
 * Returns the file name of an address in lower case, without folder, query and anchor.
 * @param {string} source - the address.
 * @returns {string} the file name.
 */
function getBaseName(source) {
    return source.replace(/[?#].*$/, '').replace(/^.*\//, '').toLowerCase();
}

/**
 * Returns the document's picture a relative name means: "logo.png", "./img/logo.png" … The
 * exact name wins (ignoring case), then the same file name in another folder.
 * @param {Object<string, string>} assets - the document's pictures by name.
 * @param {string} source - the name in the code.
 * @returns {string|null} the picture's name, null for an outside address or no match.
 */
export function getAssetName(assets, source) {
    let name = String(source || '').trim();
    try { name = decodeURIComponent(name); } catch (e) { /* keep it as it is */ }
    name = name.replace(/^\.\//, '').replace(/[?#].*$/, '');
    if (!name || isOutsideAddress(name)) return null;
    const keys = Object.keys(assets || {});
    const exact = keys.find(key => key.toLowerCase() === name.toLowerCase());
    if (exact) return exact;
    return keys.find(key => getBaseName(key) === getBaseName(name)) || null;
}

/**
 * Renders the code as a page (see the steps in the header).
 * @param {string} code - the Markdown.
 * @param {object} [options] - assets: the document's pictures by name; templateSyntax: the syntax of
 *   template placeholders (template-tags.js), or null for plain Markdown; references: for the
 *   example view of a template, the check of its addresses (md-examples.js), else null.
 * @returns {import('./state.js').RenderResult} the page, outline, problems and number of words.
 */
export function render(code, { assets = {}, templateSyntax = null, references = null } = {}) {
    const env = createEnvironment(code, templateSyntax);
    const html = getParser(templateSyntax).render(code, env);
    const template = document.createElement('template');
    template.innerHTML = html;
    const root = template.content;
    removeUnsafeHtml(root);
    const problems = [];
    renderMath(root, env, problems);
    showPictures(root, env, assets, problems, references);
    if (references) removeFilledReferences(root, references);
    removePlaceholderLinks(root);
    addAnchorProblems(root, env, problems);
    addFenceProblems(env, problems);
    addMarkdownProblems(env, problems);
    if (templateSyntax) problems.push(...checkTemplateSections(code, templateSyntax));
    problems.sort((a, b) => a.pos - b.pos);
    const words = (root.textContent.match(/[\p{L}\p{N}]+/gu) || []).length;
    const page = document.createElement('div');
    page.append(root);
    return { root: page, outline: env.outline, problems, words };
}

/**
 * Typesets the math holders with KaTeX (as text between $ without KaTeX); a formula KaTeX
 * cannot read is listed and shown in red. With a template syntax every tag shows as its text. Lists
 * every $$ that is never closed.
 * @param {DocumentFragment} root - the cleaned page.
 * @param {RenderEnvironment} env - the render environment.
 * @param {import('./state.js').Problem[]} problems - the problems; added to.
 * @returns {void}
 */
function renderMath(root, env, problems) {
    for (const holder of root.querySelectorAll('[data-md-math]')) {
        const math = env.math[+holder.dataset.mdMath];
        holder.removeAttribute('data-md-math');
        if (!math) continue;
        holder.dataset.tex = math.tex;
        if (!window.katex) { holder.textContent = math.display ? `$$${math.tex}$$` : `$${math.tex}$`; continue; }
        const tex = escapeTemplateTagsAsKatexText(math.tex, env.templateSyntax);
        try { holder.innerHTML = window.katex.renderToString(tex, { displayMode: math.display, throwOnError: true, strict: 'ignore' }); } catch (e) {
            problems.push({ ...getMathRange(env, math), kind: 'warn', rule: 'md-math', msg: 'Math: ' + String(e.message || e).replace(/^KaTeX parse error:\s*/, '') });
            holder.innerHTML = window.katex.renderToString(tex, { displayMode: math.display, throwOnError: false, strict: 'ignore' });
        }
    }
    for (const line of env.unclosedMath || []) problems.push({ ...getMarkerRange(env, line, '$$'), kind: 'error', rule: 'md-math-block-open', msg: '$$ is never closed - add a line with $$ after the formula' });
}

/**
 * Returns the range of a formula in the code: from its opening to its closing $ or $$ when the
 * code holds it as written, else its start.
 * @param {RenderEnvironment} env - the render environment.
 * @param {{tex: string, display: boolean, pos: number}} math - the formula.
 * @returns {{pos: number, end?: number}} the range.
 */
function getMathRange(env, math) {
    const marker = env.code.startsWith('$$', math.pos) ? '$$' : '$';
    const written = marker + math.tex + marker;
    return env.code.startsWith(written, math.pos) ? { pos: math.pos, end: math.pos + written.length } : { pos: math.pos };
}

/**
 * Returns the range of a marker (```, ~~~, $$) on a line and the rest of the line after it.
 * @param {RenderEnvironment} env - the render environment.
 * @param {number} line - the line, 0-based.
 * @param {string} marker - the marker.
 * @returns {{pos: number, end: number}} the range from the marker to the end of the line.
 */
function getMarkerRange(env, line, marker) {
    const lineStart = getLineOffset(env, line);
    const lineEnd = line + 1 < env.starts.length ? getLineOffset(env, line + 1) - 1 : env.code.length;
    const text = env.code.slice(lineStart, lineEnd);
    const at = Math.max(0, text.indexOf(marker));
    return { pos: lineStart + at, end: lineStart + Math.max(at + marker.length, text.trimEnd().length) };
}

/**
 * Shows the pictures that a relative name finds among the document's pictures (the code keeps
 * the name); a PDF shows as a framed name, a missing picture as its name in a frame and once in
 * the problems. An outside address that holds a template placeholder, and with a template syntax
 * every address that holds one, shows as a placeholder picture: it is filled in later and loads
 * nothing. In the example view an address that does not stand in the code as written shows its
 * example picture or a picture of the document, else a placeholder picture.
 * @param {DocumentFragment} root - the cleaned page.
 * @param {RenderEnvironment} env - the render environment.
 * @param {Object<string, string>} assets - the document's pictures by name.
 * @param {import('./state.js').Problem[]} problems - the problems; added to.
 * @param {?import('./md-examples.js').ReferenceCheck} references - the check of the example view's addresses, or null.
 * @returns {void}
 */
function showPictures(root, env, assets, problems, references) {
    const missing = new Set();
    for (const picture of root.querySelectorAll('img')) {
        const source = picture.getAttribute('src') || '';
        if (isPlaceholderPicture(source, env)) { picture.src = buildTemplatePicture(getShownAddress(source)); continue; }
        if (references && source && !references.isLoadable(source)) { showFilledPicture(picture, source, assets, references); continue; }
        if (!source || isOutsideAddress(source)) continue;
        const key = getAssetName(assets, source);
        if (key && /^data:image\//.test(assets[key])) { picture.src = assets[key]; picture.dataset.mdName = key; continue; }
        const isPdf = key && /^data:application\/pdf/.test(assets[key]);
        setFrameInPlace(picture, isPdf ? 'md-file' : 'md-picture-missing', isPdf ? key : source);
        if (isPdf || missing.has(source)) continue;
        missing.add(source);
        problems.push({ ...getPictureRange(env, source), kind: 'warn', rule: 'md-picture-missing', msg: `Picture "${source}" not found - drag the picture into the editor (or add it in the Pictures tab)` });
    }
}

/**
 * Shows a picture of the example view whose address holds filled text: the example picture its
 * generated name stands for, a picture of the document of that name, else a placeholder picture
 * with the address as written; nothing is loaded.
 * @param {HTMLImageElement} picture - the picture.
 * @param {string} source - its address in the filled page.
 * @param {Object<string, string>} assets - the document's pictures by name.
 * @param {import('./md-examples.js').ReferenceCheck} references - the check of the example view's addresses.
 * @returns {void}
 */
function showFilledPicture(picture, source, assets, references) {
    const example = references.getExamplePicture(source);
    const key = example ? null : getAssetName(assets, source);
    picture.src = example || (key && /^data:image\//.test(assets[key]) ? assets[key] : buildTemplatePicture(getShownAddress(source)));
}

/**
 * Removes the addresses of the example view that do not stand in the code as written: a link
 * leads to "#" (a link to an #anchor of the page stays), a style loses the declarations that load
 * such an address or hold a fill, any other element its src.
 * @param {DocumentFragment} root - the cleaned page.
 * @param {import('./md-examples.js').ReferenceCheck} references - the check of the example view's addresses.
 * @returns {void}
 */
function removeFilledReferences(root, references) {
    for (const link of root.querySelectorAll('a[href]')) if (!isLinkInCode(link, references)) link.setAttribute('href', '#');
    for (const element of root.querySelectorAll('[src]:not(img)')) if (!references.isLoadable(element.getAttribute('src'))) element.removeAttribute('src');
    for (const element of root.querySelectorAll('[style]')) {
        const style = element.getAttribute('style');
        if (!/url\s*\(/i.test(style) && !references.isFilled(style)) continue;
        element.setAttribute('style', style.split(';').filter(declaration => isStyleDeclarationInCode(declaration, references)).join(';'));
    }
}

/**
 * Tells whether a link of the example view may keep its address: a link to an #anchor of the page,
 * an address that stands in the code as written, or an address the parser made of text that
 * stands in the code (www.example.com becomes http://www.example.com, a mail address mailto:…).
 * @param {HTMLAnchorElement} link - the link.
 * @param {import('./md-examples.js').ReferenceCheck} references - the check of the example view's addresses.
 * @returns {boolean} true when the link keeps its address.
 */
function isLinkInCode(link, references) {
    const href = link.getAttribute('href'), text = link.textContent;
    if (href.startsWith('#') || references.isLoadable(href)) return true;
    return Boolean(text) && (href === 'http://' + text || href === 'mailto:' + text) && references.isLoadable(text);
}

/**
 * Tells whether a style declaration of the example view may stay: it holds no fill, and every
 * address it loads stands in the code as written.
 * @param {string} declaration - one declaration of a style attribute.
 * @param {import('./md-examples.js').ReferenceCheck} references - the check of the example view's addresses.
 * @returns {boolean} true when the declaration may stay.
 */
function isStyleDeclarationInCode(declaration, references) {
    return !references.isFilled(declaration) && [...declaration.matchAll(STYLE_ADDRESS)].every(match => references.isLoadable((match[1] ?? match[2] ?? match[3]).trim()));
}

/**
 * Lets every link whose address holds a template placeholder lead to "#", in every view and
 * without the option, so following it requests nothing.
 * @param {DocumentFragment} root - the cleaned page.
 * @returns {void}
 */
function removePlaceholderLinks(root) {
    for (const link of root.querySelectorAll('a[href]')) if (hasTemplatePlaceholder(link.getAttribute('href'))) link.setAttribute('href', '#');
}

/**
 * Tells whether a picture's address is a placeholder the preview shows as a placeholder picture:
 * an outside address that holds a placeholder, and with a template syntax every address that holds one.
 * @param {string} source - the picture's address.
 * @param {RenderEnvironment} env - the render environment.
 * @returns {boolean} true for a placeholder picture.
 */
function isPlaceholderPicture(source, env) {
    return hasTemplatePlaceholder(source) && (Boolean(env.templateSyntax) || isOutsideAddress(source));
}

/**
 * Returns an address as written: its percent-encoding read back where it can be.
 * @param {string} source - the address as the parser wrote it.
 * @returns {string} the address decoded, or as it is.
 */
function getShownAddress(source) {
    try { return decodeURIComponent(source); } catch (e) { return source; }
}

/**
 * Replaces a picture by a framed name that keeps its place in the code.
 * @param {HTMLImageElement} picture - the picture.
 * @param {string} className - "md-file" or "md-picture-missing".
 * @param {string} text - the name shown.
 * @returns {void}
 */
function setFrameInPlace(picture, className, text) {
    const frame = document.createElement('span');
    frame.className = className;
    frame.textContent = text;
    if (picture.dataset.mdP) frame.dataset.mdP = picture.dataset.mdP;
    picture.replaceWith(frame);
}

/**
 * Returns where a picture stands in the code: its ![…](…) up to the ")", else its name in an
 * HTML attribute.
 * @param {RenderEnvironment} env - the render environment.
 * @param {string} source - the picture's address.
 * @returns {{pos: number, end?: number}} the range; at 0 without end when it is not found.
 */
function getPictureRange(env, source) {
    const reference = env.images.find(image => image.src === source);
    if (reference) return getBracketedRange(env.code, reference.pos);
    const inHtml = [`"${source}"`, `'${source}'`, `=${source}`].map(quoted => [quoted, env.code.indexOf(quoted)]).find(([, k]) => k >= 0);
    return inHtml ? { pos: inHtml[1] + 1, end: inHtml[1] + 1 + source.length } : { pos: 0 };
}

/**
 * Returns the range of a link or picture from its start to the ")" that closes its address on
 * the same line (parentheses inside the address counted, escaped ones skipped).
 * @param {string} code - the code.
 * @param {number} pos - where the link or picture starts.
 * @returns {{pos: number, end?: number}} the range; without end when the ")" is not on the line.
 */
function getBracketedRange(code, pos) {
    const open = code.indexOf('](', pos), lineEnd = code.indexOf('\n', pos);
    const limit = lineEnd < 0 ? code.length : lineEnd;
    if (open < 0 || open > limit) return { pos };
    let depth = 0;
    for (let index = open + 1; index < limit; index++) {
        if (code[index] === '\\') { index++; continue; }
        if (code[index] === '(') depth++;
        else if (code[index] === ')' && --depth === 0) return { pos, end: index + 1 };
    }
    return { pos };
}

/**
 * Lists the links to #anchors that no heading or anchor of the page has. With a template syntax
 * an anchor that holds a placeholder is filled in later.
 * @param {DocumentFragment} root - the cleaned page.
 * @param {RenderEnvironment} env - the render environment.
 * @param {import('./state.js').Problem[]} problems - the problems; added to.
 * @returns {void}
 */
function addAnchorProblems(root, env, problems) {
    const ids = new Set([...root.querySelectorAll('[id]')].map(element => element.id));
    for (const link of env.links) {
        if (env.templateSyntax && hasTemplatePlaceholder(link.href)) continue;
        let target = link.href.slice(1);
        try { target = decodeURIComponent(target); } catch (e) { /* keep it */ }
        if (target && !ids.has(target.startsWith(ID_PREFIX) ? target : ID_PREFIX + target)) problems.push({ ...getBracketedRange(env.code, env.code[link.pos - 1] === '[' ? link.pos - 1 : link.pos), kind: 'warn', rule: 'md-anchor-missing', msg: `The link to "#${target}" has no heading or anchor of that name` });
    }
}

/**
 * Lists the code blocks that are never closed: they run to the end of their block.
 * @param {RenderEnvironment} env - the render environment.
 * @param {import('./state.js').Problem[]} problems - the problems; added to.
 * @returns {void}
 */
function addFenceProblems(env, problems) {
    for (const fence of env.fences) {
        const last = fence.map[1] - 1;
        const text = last > fence.map[0] && last < env.starts.length ? env.code.slice(getLineOffset(env, last), getLineOffset(env, last + 1)).replace(/^[\s>]*/, '').trim() : '';
        const marker = fence.markup[0];
        const closed = text.length >= fence.markup.length && text.split('').every(character => character === marker);
        if (!closed) problems.push({ ...getMarkerRange(env, fence.map[0], fence.markup), kind: 'error', rule: 'md-fence-open', msg: `This code block (${fence.markup}) is never closed - add a line with ${fence.markup} after the code` });
    }
}

/**
 * Returns the text of the page as plain text: math as its TeX, pictures as their alt text,
 * task boxes as [x] and [ ]. The text is laid out off screen once to read it as shown.
 * @param {HTMLElement} page - the preview's page.
 * @returns {string} the text, ending with a line break.
 */
export function getPlainText(page) {
    const copy = page.cloneNode(true);
    copy.querySelectorAll('.md-math, .md-math-block').forEach(math => math.replaceWith(math.classList.contains('md-math') ? `$${math.dataset.tex || ''}$` : `\n$$${math.dataset.tex || ''}$$\n`));
    copy.querySelectorAll('img').forEach(picture => picture.replaceWith(picture.alt ? `[${picture.alt}]` : ''));
    copy.querySelectorAll('input.md-task').forEach(box => box.replaceWith(box.checked ? '[x] ' : '[ ] '));
    const box = document.createElement('div');
    box.className = 'md-doc';
    box.style.cssText = 'position:fixed;left:-100000px;top:0;width:800px';
    box.append(...copy.childNodes);
    document.body.append(box);
    const text = box.innerText.replace(/\n{3,}/g, '\n\n').trim() + '\n';
    box.remove();
    return text;
}
