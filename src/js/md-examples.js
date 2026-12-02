/**
 * The example view of the Markdown editor: the template filled with the page's examples
 * (template-expansion.js), each example written for its place in Markdown, and the places of the
 * rendered page led back to the code.
 *
 * buildMarkdownView() runs these steps:
 *   1. fill the template once with a neutral letter for every value, so sections and list rows
 *      are applied, and find the place of every fill in that text: Markdown text, a code span, a
 *      code block, math, raw HTML, or a link or picture address, and whether it stands in a table
 *      (the blocks as the parser reads them, the spans of a paragraph by a scan of its text);
 *   2. fill the template with the examples, each written for the place of its fill: text gets
 *      Markdown's punctuation escaped and line breaks as <br>, code the text without what would end
 *      it, math a \text group, raw HTML entities, an address percent-escapes; a fill in an address
 *      or in raw HTML starts with an invisible mark, and a picture placeholder there gets a
 *      generated name that stands for its example picture; a line of section tags (with the pipes
 *      of a table row or the marks of a quote) is left out with its line break;
 *   3. hand back the filled text, its map and the check of addresses (createReferenceCheck): an
 *      address of the filled page loads only when it holds no mark of a fill and stands in the code
 *      as written, apart from every tag; an example picture's generated name shows the picture
 *      from memory; removeFillMarks() takes the marks out of the page afterwards.
 * convertViewPlaces() leads the places of the page rendered from the filled text back to the code:
 * blocks, cells, links and pictures to their place; a run of copied text stays editable at its
 * place in the code, a run with an example becomes read-only; a task box with an example loses
 * its switch.
 */

import { getTemplateTags, escapeKatexText } from './template-tags.js?v=2';
import { expandTemplate, getCodeOffsetByViewOffset, getCopiedCodeRange } from './template-expansion.js?v=2';
import { getMarkdownBlocks, getLineStarts } from './markdown.js?v=11';
import { getRunOffsets } from './inplace-text.js?v=2';
import { escapeHtml } from './util.js?v=4';

/** What the text of a control line may hold besides its section tags: spaces, quote marks and table pipes. */
const CONTROL_LINE = /^[\s>|]*$/;
/** What every value is filled with to find the places of the fills. */
const NEUTRAL_FILL = 'x';
/** The invisible mark at the start of a fill in an address or in raw HTML, and the form an address carries it in. */
const FILL_MARK = '\uE000';
const ENCODED_FILL_MARK = '%EE%80%80';
/** The ASCII punctuation Markdown reads as markup; each gets a backslash in text. */
const MARKDOWN_PUNCTUATION = /[!-/:-@[-`{-~]/g;
/** The characters of an address written as percent-escapes. */
const ADDRESS_UNSAFE = /[\s()<>"'\\`|]/g;
/** The characters of raw HTML written as entities. */
const HTML_UNSAFE = /[&<>"'=`|\s]/g;
/** The zero-width space put after every backtick and tilde of an example in a code block, so no fence forms. */
const ZERO_WIDTH_SPACE = '\u200b';
/** The most places of the code looked at for one address. */
const MAX_ADDRESS_TRIES = 1000;
/** An autolink: <scheme:…> or <name@host>. */
const AUTOLINK = /^<(?:[A-Za-z][A-Za-z0-9+.-]{1,31}:[^<>\s]*|[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)*)>/;
/** The start of raw HTML: a start or end tag, a comment, a processing instruction or a declaration. */
const HTML_START = /^<(?:\/?[A-Za-z]|!--|\?|![A-Za-z]|!\[CDATA\[)/;
/** A link reference definition at a line's start (after quote marks), up to its address. */
const REFERENCE_DEFINITION = /^[ \t>]*\[[^\]\n]+\]:[ \t]*/;
/** A blank line, which ends every span of text. */
const BLANK_LINE = /\n[ \t>]*\n/;
/** What stands before the content of a line: spaces, quote marks and a list marker. */
const LINE_START = /^([ \t>]*)((?:[-+*]|\d{1,9}[.)])[ \t]+)?([ \t]*)/;
/** The end of filled text where a line's content starts: a line break or the start, then spaces, quote marks and a list marker. */
const CONTENT_START = /(?:^|\n)[ \t>]*(?:(?:[-+*]|\d{1,9}[.)])[ \t]+)?[ \t]*$/;

/**
 * Where a fill stands in the filled text.
 * @typedef {object} MarkdownPlace
 * @property {string} kind - "text", "code", "block-code", "math", "html" or "address".
 * @property {string} prefix - what a continued line needs before its text (spaces and quote marks).
 * @property {boolean} inTable - true in a row of a table, where "|" ends a cell.
 */

/**
 * A stretch of the text that is not Markdown text.
 * @typedef {object} MarkdownZone
 * @property {string} kind - "code", "block-code", "math", "html" or "address".
 * @property {number} start - where it starts.
 * @property {number} end - where it ends.
 */

/**
 * The places of a text: its zones, and the stretches that are tables.
 * @typedef {object} MarkdownLayout
 * @property {MarkdownZone[]} zones - the stretches that are not Markdown text, in order.
 * @property {Array<{start: number, end: number}>} tables - the stretches that are tables.
 */

/**
 * The filled text with its map and the example pictures of its generated names.
 * @typedef {object} MarkdownView
 * @property {string} text - the filled text.
 * @property {import('./template-expansion.js').ViewSegment[]} map - its map to the code.
 * @property {Map<string, import('./template-pictures.js').ExamplePicture>} pictures - the example pictures by the name written for them.
 */

/**
 * What the renderer asks about an address of the filled page (render's `references`).
 * @typedef {object} ReferenceCheck
 * @property {function(string): boolean} isLoadable - true when the address holds no fill and stands in the code as
 *     written, apart from every tag.
 * @property {function(string): boolean} isFilled - true when a text of the page holds a fill of an address or of raw HTML.
 * @property {function(string): ?string} getExamplePicture - the data address of the example picture a generated name stands for, else null.
 */

/**
 * Fills the template with the examples (steps 1 and 2 of the header).
 * @param {string} code - the template.
 * @param {import('./template-tags.js').TemplateSyntax} syntax - the syntax.
 * @param {?import('./template-examples.js').TemplateExamples} examples - the page's examples.
 * @returns {MarkdownView} the filled text, its map and the example pictures of its names.
 * @throws {import('./template-expansion.js').TemplateExpansionError} when the filling goes past its limits.
 */
export function buildMarkdownView(code, syntax, examples) {
    const places = getFillPlaces(code, syntax, examples).map(item => item.place);
    const pictures = new Map();
    let index = 0;
    /**
     * Writes a fill for its place; the fills come in the order of the first filling.
     * @param {import('./template-tags.js').TemplateTag} tag - the tag.
     * @param {import('./template-expansion.js').TagFill} fill - what it is filled with.
     * @param {string} before - the filled text just before the fill.
     * @returns {string} the Markdown of the fill.
     */
    const writeFill = (tag, fill, before) => {
        const place = places[index++] || { kind: 'text', prefix: '', inTable: false };
        return writeMarkdownFill(place, getReferenceFill(place, fill, code, pictures), before);
    };
    const view = expandTemplate(code, syntax, { examples, writeFill, controlLine: CONTROL_LINE });
    return { ...view, pictures };
}

/**
 * Returns the place of every fill (step 1 of the header), in the order the template is filled.
 * @param {string} code - the template.
 * @param {import('./template-tags.js').TemplateSyntax} syntax - the syntax.
 * @param {?import('./template-examples.js').TemplateExamples} examples - the page's examples.
 * @returns {Array<{codeStart: number, place: MarkdownPlace}>} the start of each fill's tag in the code and its place.
 * @throws {import('./template-expansion.js').TemplateExpansionError} when the filling goes past its limits.
 */
export function getFillPlaces(code, syntax, examples) {
    const neutral = expandTemplate(code, syntax, { examples, writeFill: () => NEUTRAL_FILL, controlLine: CONTROL_LINE });
    const layout = getMarkdownLayout(neutral.text);
    return neutral.map.filter(segment => segment.kind === 'fill').map(segment => ({ codeStart: segment.codeStart, place: getPlaceAt(neutral.text, layout, segment.viewStart) }));
}

/**
 * Returns the place of an offset of a text.
 * @param {string} text - the text.
 * @param {MarkdownLayout} layout - its zones and tables.
 * @param {number} offset - the offset.
 * @returns {MarkdownPlace} the place.
 */
function getPlaceAt(text, layout, offset) {
    const zone = layout.zones.find(item => item.start <= offset && offset < item.end);
    const inTable = layout.tables.some(table => table.start <= offset && offset < table.end);
    return { kind: zone ? zone.kind : 'text', prefix: getLinePrefix(text, offset), inTable };
}

/**
 * Returns what a continued line needs before its text: the spaces and quote marks of the line, a
 * list marker as spaces of its width, and the spaces after it.
 * @param {string} text - the text.
 * @param {number} offset - a place on the line.
 * @returns {string} the prefix.
 */
function getLinePrefix(text, offset) {
    const lineStart = text.lastIndexOf('\n', offset - 1) + 1;
    const match = LINE_START.exec(text.slice(lineStart, offset));
    return match[1] + ' '.repeat((match[2] || '').length) + match[3];
}

/**
 * Returns the fill as an address takes it: an example picture in an address or raw HTML becomes a
 * generated name (found nowhere in the code) that stands for the picture; other fills stay.
 * @param {MarkdownPlace} place - the fill's place.
 * @param {import('./template-expansion.js').TagFill} fill - what the tag is filled with.
 * @param {string} code - the template.
 * @param {Map<string, import('./template-pictures.js').ExamplePicture>} pictures - the pictures by generated name; added to.
 * @returns {import('./template-expansion.js').TagFill} the fill to write.
 */
function getReferenceFill(place, fill, code, pictures) {
    if (fill.kind !== 'image' || (place.kind !== 'address' && place.kind !== 'html')) return fill;
    for (const [name, picture] of pictures) if (picture === fill.picture) return { ...fill, text: name };
    let number = pictures.size + 1, name;
    do { name = `example-picture-${number++}.${fill.picture.extension}`; } while (code.includes(name) || pictures.has(name));
    pictures.set(name, fill.picture);
    return { ...fill, text: name };
}

/**
 * Returns the stretches of a text that are not Markdown text and those that are tables: the code,
 * math and raw HTML blocks as the parser reads them, and in the other lines the code spans, math,
 * raw HTML and addresses.
 * @param {string} text - the text, without tags.
 * @returns {MarkdownLayout} the zones and the tables.
 */
function getMarkdownLayout(text) {
    const starts = getLineStarts(text);
    /**
     * Returns the offset of a line's start, the text's end past the last line.
     * @param {number} line - the line, 0-based.
     * @returns {number} the offset.
     */
    const getOffset = line => (line < starts.length ? starts[line] : text.length);
    const layout = { zones: [], tables: [] };
    let last = 0;
    for (const block of getMarkdownBlocks(text)) {
        const start = getOffset(block.from), end = getOffset(block.to);
        if (block.kind === 'table') { layout.tables.push({ start, end }); continue; }
        if (start < last) continue;
        addInlineZones(text, last, start, layout.zones);
        layout.zones.push({ kind: block.kind, start, end });
        last = end;
    }
    addInlineZones(text, last, text.length, layout.zones);
    return layout;
}

/**
 * Adds the stretches of a part of the text that are code spans, math, raw HTML or addresses.
 * @param {string} text - the text.
 * @param {number} from - where the part starts.
 * @param {number} to - where it ends.
 * @param {MarkdownZone[]} zones - the stretches; added to, in order.
 * @returns {void}
 */
function addInlineZones(text, from, to, zones) {
    let index = from;
    while (index < to) {
        const zone = readInlineZone(text, index, to);
        if (zone && zone.kind) { zones.push(zone); index = Math.max(zone.end, index + 1); continue; }
        if (zone) { index = zone.end; continue; }
        index += text[index] === '\\' ? 2 : 1;
    }
}

/**
 * Reads the stretch that starts at a place: a code span, math, an autolink, raw HTML, a link's
 * address or the address of a link reference definition; a run of backticks that is never closed
 * is passed over whole.
 * @param {string} text - the text.
 * @param {number} index - the place.
 * @param {number} to - where the part being read ends.
 * @returns {?{kind: ?string, start: number, end: number}} the stretch (kind null for a run passed over), or null.
 */
function readInlineZone(text, index, to) {
    const character = text[index];
    if ((index === 0 || text[index - 1] === '\n') && REFERENCE_DEFINITION.test(text.slice(index, index + 1000))) return readDefinitionAddress(text, index);
    if (character === '`') return readCodeSpan(text, index, to);
    if (character === '$') return readMath(text, index, to);
    if (character === '<') return readAngleZone(text, index, to);
    if (character === ']' && text[index + 1] === '(') return readLinkAddress(text, index + 2, to);
    return null;
}

/**
 * Returns where the span of text that a place starts in ends: at the next blank line or the end of
 * the part.
 * @param {string} text - the text.
 * @param {number} index - the place.
 * @param {number} to - where the part being read ends.
 * @returns {number} the end of the span.
 */
function getSpanEnd(text, index, to) {
    const blank = BLANK_LINE.exec(text.slice(index, to));
    return blank ? index + blank.index : to;
}

/**
 * Reads the address of a link reference definition ([label]: address), also on the next line.
 * @param {string} text - the text.
 * @param {number} index - the line's start.
 * @returns {MarkdownZone} the address.
 */
function readDefinitionAddress(text, index) {
    let start = index + REFERENCE_DEFINITION.exec(text.slice(index, index + 1000))[0].length;
    if (text[start] === '\n') start += /^\n[ \t>]*/.exec(text.slice(start))[0].length;
    let end = start;
    while (end < text.length && !/\s/.test(text[end])) end++;
    return { kind: 'address', start, end };
}

/**
 * Reads a code span: a run of backticks up to the next run of the same length within its span of
 * text.
 * @param {string} text - the text.
 * @param {number} index - where the run starts.
 * @param {number} to - where the part being read ends.
 * @returns {{kind: ?string, start: number, end: number}} the code span, or the run passed over (kind null) when it is never closed.
 */
function readCodeSpan(text, index, to) {
    const length = /^`+/.exec(text.slice(index, index + 100))[0].length;
    const closing = new RegExp(`(?<!\`)\`{${length}}(?!\`)`, 'g');
    closing.lastIndex = index + length;
    const match = closing.exec(text);
    if (!match || match.index >= getSpanEnd(text, index, to)) return { kind: null, start: index, end: index + length };
    return { kind: 'code', start: index, end: match.index + length };
}

/**
 * Reads math as the parser does: $$…$$, or $…$ whose $ opens before a non-space and closes after a
 * non-space and not before a digit.
 * @param {string} text - the text.
 * @param {number} index - where the $ stands.
 * @param {number} to - where the part being read ends.
 * @returns {?MarkdownZone} the math, or null when the $ is text.
 */
function readMath(text, index, to) {
    const spanEnd = getSpanEnd(text, index, to);
    if (text[index + 1] === '$') {
        const end = text.indexOf('$$', index + 2);
        return end < 0 || end + 2 > spanEnd ? null : { kind: 'math', start: index, end: end + 2 };
    }
    if (index + 1 >= to || /\s/.test(text[index + 1])) return null;
    for (let end = text.indexOf('$', index + 1); end >= 0 && end < spanEnd; end = text.indexOf('$', end + 1)) {
        if (text[end - 1] === '\\' || /\s/.test(text[end - 1]) || /\d/.test(text[end + 1] || '')) continue;
        return { kind: 'math', start: index, end: end + 1 };
    }
    return null;
}

/**
 * Reads what starts with "<": an autolink (an address) or raw HTML up to its end.
 * @param {string} text - the text.
 * @param {number} index - where the "<" stands.
 * @param {number} to - where the part being read ends.
 * @returns {?MarkdownZone} the stretch, or null when the "<" is text.
 */
function readAngleZone(text, index, to) {
    const head = text.slice(index, Math.min(to, index + 2000));
    const autolink = AUTOLINK.exec(head);
    if (autolink) return { kind: 'address', start: index, end: index + autolink[0].length };
    if (!HTML_START.test(head)) return null;
    const ending = head.startsWith('<!--') ? '-->' : head.startsWith('<?') ? '?>' : head.startsWith('<![CDATA[') ? ']]>' : null;
    if (ending) {
        const end = text.indexOf(ending, index + 2);
        return { kind: 'html', start: index, end: end < 0 || end >= to ? to : end + ending.length };
    }
    return { kind: 'html', start: index, end: findTagEnd(text, index, to) };
}

/**
 * Returns where a markup tag ends: after its ">", quotes read as values.
 * @param {string} text - the text.
 * @param {number} index - where the "<" stands.
 * @param {number} to - where the part being read ends.
 * @returns {number} the place after the ">", or the end of the part.
 */
function findTagEnd(text, index, to) {
    let quote = '';
    for (let end = index + 1; end < to; end++) {
        const character = text[end];
        if (quote) { if (character === quote) quote = ''; continue; }
        if (character === '"' || character === "'") quote = character;
        else if (character === '>') return end + 1;
    }
    return to;
}

/**
 * Reads a link's or picture's address after "](": the address up to a space or the closing
 * parenthesis (parentheses inside it balanced, or the address in angle brackets); a title after it
 * is Markdown text.
 * @param {string} text - the text.
 * @param {number} start - the place after "(".
 * @param {number} to - where the part being read ends.
 * @returns {MarkdownZone} the address.
 */
function readLinkAddress(text, start, to) {
    let index = start;
    while (index < to && (text[index] === ' ' || text[index] === '\t')) index++;
    if (text[index] === '<') {
        const end = text.indexOf('>', index);
        return { kind: 'address', start: index, end: end < 0 || end >= to ? to : end + 1 };
    }
    let depth = 0, end = index;
    for (; end < to; end++) {
        const character = text[end];
        if (character === '\\') { end++; continue; }
        if (/\s/.test(character)) break;
        if (character === '(') depth++;
        else if (character === ')' && depth-- === 0) break;
    }
    return { kind: 'address', start: index, end: Math.min(end, to) };
}

/**
 * Writes a fill for its place in Markdown.
 * @param {MarkdownPlace} place - where the fill stands.
 * @param {import('./template-expansion.js').TagFill} fill - what it is filled with.
 * @param {string} [before=''] - the filled text just before the fill.
 * @returns {string} the Markdown of the fill.
 */
export function writeMarkdownFill(place, fill, before = '') {
    const text = fill.text;
    switch (place.kind) {
        case 'code': return text.replace(/`/g, '').replace(/\s*\n\s*/g, ' ').replace(/\|/g, place.inTable ? '\\|' : '|');
        case 'block-code': return text.replace(/[`~]/g, character => character + ZERO_WIDTH_SPACE).replace(/\n/g, '\n' + place.prefix);
        case 'math': return `{\\text{${escapeKatexText(text.replace(/\s+/g, ' ')).replace(/\|/g, '\\textbar{}')}}}`;
        case 'html': return FILL_MARK + writeHtmlFill(text, before);
        case 'address': return FILL_MARK + text.replace(ADDRESS_UNSAFE, character => '%' + character.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0'));
        default: return writeTextFill(text, before);
    }
}

/**
 * Writes a fill in Markdown text: every ASCII punctuation character escaped with a backslash, line
 * breaks as <br>, at the start of a line's content without its leading spaces (which would make a
 * code block), and after a backslash of the template with a backslash of its own, so the template's
 * backslash stays a backslash.
 * @param {string} text - the fill's text.
 * @param {string} before - the filled text just before the fill.
 * @returns {string} the Markdown.
 */
function writeTextFill(text, before) {
    const plain = CONTENT_START.test(before) ? text.replace(/^\s+/, '') : text;
    const written = plain.replace(MARKDOWN_PUNCTUATION, character => '\\' + character).replace(/\r?\n/g, '<br>');
    const isAfterBackslash = /(?:^|[^\\])(?:\\\\)*\\$/.test(before);
    return written && isAfterBackslash ? '\\' + written : written;
}

/**
 * Writes a fill in raw HTML: the characters of markup, quotes, pipes and white space as entities
 * (so it stays one attribute value, also without quotes), and right after "<" or "</" and the
 * letters of a tag name the first character too, so the fill never starts or continues markup.
 * @param {string} text - the fill's text.
 * @param {string} before - the filled text just before the fill.
 * @returns {string} the HTML of the fill.
 */
function writeHtmlFill(text, before) {
    const escaped = text.replace(HTML_UNSAFE, character => `&#${character.charCodeAt(0)};`);
    if (!/<\/?[A-Za-z0-9:-]*$/.test(before) || !escaped || escaped[0] === '&') return escaped;
    const first = String.fromCodePoint(escaped.codePointAt(0));
    return `&#${first.codePointAt(0)};` + escaped.slice(first.length);
}

/**
 * Creates the check of the addresses of the filled page (step 3 of the header).
 * @param {string} code - the template.
 * @param {import('./template-tags.js').TemplateSyntax} syntax - the syntax.
 * @param {MarkdownView} view - the filled text with the example pictures of its names.
 * @returns {ReferenceCheck} the check.
 */
export function createReferenceCheck(code, syntax, view) {
    const tags = getTemplateTags(code, syntax);
    return {
        isLoadable: address => !hasFillMark(address) && getAddressForms(address).some(form => hasCopiedOccurrence(code, tags, form)),
        isFilled: hasFillMark,
        getExamplePicture: address => view.pictures.get(removeFillMark(address))?.dataUrl ?? null,
    };
}

/**
 * Tells whether a text holds the mark of a fill, also as the percent-escapes of an address.
 * @param {string} text - the text.
 * @returns {boolean} true when it holds the mark.
 */
function hasFillMark(text) {
    return text.includes(FILL_MARK) || text.toUpperCase().includes(ENCODED_FILL_MARK);
}

/**
 * Returns a text without the marks of fills.
 * @param {string} text - the text.
 * @returns {string} the text without marks.
 */
function removeFillMark(text) {
    return text.split(FILL_MARK).join('').replace(/%EE%80%80/gi, '');
}

/**
 * Returns the forms an address may have in the code: as the page holds it, with its
 * percent-escapes read, with its parentheses escaped by a backslash, and with the characters of
 * HTML as entities.
 * @param {string} address - the address of the page.
 * @returns {string[]} the forms, without empty ones.
 */
function getAddressForms(address) {
    let decoded = address;
    try { decoded = decodeURI(address); } catch (error) { /* keep it as it is */ }
    return [...new Set([address, decoded, decoded.replace(/[()]/g, '\\$&'), escapeHtml(address)])].filter(Boolean);
}

/**
 * Tells whether a text stands in the code apart from every tag: one of its places neither holds
 * nor touches a tag.
 * @param {string} code - the template.
 * @param {import('./template-tags.js').TemplateTag[]} tags - its tags, in order.
 * @param {string} text - the text looked for.
 * @returns {boolean} true when such a place is found.
 */
function hasCopiedOccurrence(code, tags, text) {
    let tries = 0;
    for (let start = code.indexOf(text); start >= 0 && tries < MAX_ADDRESS_TRIES; start = code.indexOf(text, start + 1), tries++) {
        const end = start + text.length;
        if (!tags.some(tag => tag.start <= end && tag.end >= start)) return true;
    }
    return false;
}

/**
 * Takes the marks of fills out of a rendered page: out of every text and every attribute.
 * @param {ParentNode} root - the rendered page; changed in place.
 * @returns {void}
 */
export function removeFillMarks(root) {
    const ownerDocument = root.ownerDocument || root;
    const walker = ownerDocument.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) if (walker.currentNode.nodeValue.includes(FILL_MARK)) walker.currentNode.nodeValue = removeFillMark(walker.currentNode.nodeValue);
    for (const element of root.querySelectorAll('*')) {
        for (const attribute of [...element.attributes]) if (hasFillMark(attribute.value)) element.setAttribute(attribute.name, removeFillMark(attribute.value));
    }
}

/**
 * Leads the places of a page rendered from the filled text back to the code (see the header).
 * @param {ParentNode} root - the rendered page; changed in place.
 * @param {MarkdownView} view - the filled text and its map.
 * @returns {void}
 */
export function convertViewPlaces(root, view) {
    const map = view.map;
    for (const name of ['mdP', 'mdE']) {
        const attribute = name === 'mdP' ? 'data-md-p' : 'data-md-e';
        for (const element of root.querySelectorAll(`[${attribute}]`)) {
            if (element.dataset[name] !== '') element.dataset[name] = String(getCodeOffsetByViewOffset(map, +element.dataset[name]));
        }
    }
    root.querySelectorAll('.t[data-md-s]').forEach(run => convertRun(run, view));
    root.querySelectorAll('input.md-task[data-md-box]').forEach(box => convertTaskBox(box, map));
}

/**
 * Leads a run of text back to the code: a run of copied text keeps its place in the code and stays
 * editable, a run with an example becomes a read-only span at its place.
 * @param {HTMLElement} run - the run (.t with data-md-s in the filled text).
 * @param {MarkdownView} view - the filled text and its map.
 * @returns {void}
 */
function convertRun(run, view) {
    const start = +run.dataset.mdS;
    const offsets = getRunOffsets(view.text, run.textContent, start);
    const range = offsets ? getCopiedCodeRange(view.map, start, offsets[offsets.length - 1]) : null;
    if (range) { run.dataset.mdS = String(range.start); return; }
    run.classList.remove('t');
    run.removeAttribute('data-md-s');
    run.dataset.mdP = String(getCodeOffsetByViewOffset(view.map, start));
}

/**
 * Leads a task box back to the code: a box of copied text ticks its task in the code, a box from an
 * example keeps no switch.
 * @param {HTMLInputElement} box - the box with its place in the filled text.
 * @param {import('./template-expansion.js').ViewSegment[]} map - the map.
 * @returns {void}
 */
function convertTaskBox(box, map) {
    const at = +box.dataset.mdBox;
    const range = box.dataset.mdBox !== '' ? getCopiedCodeRange(map, at - 1, at + 2) : null;
    if (range) box.dataset.mdBox = String(range.start + 1);
    else box.removeAttribute('data-md-box');
}

/**
 * Leads the outline of the filled page back to the code.
 * @param {import('./state.js').OutlineEntry[]} outline - the outline of the filled page.
 * @param {import('./template-expansion.js').ViewSegment[]} map - the map.
 * @returns {import('./state.js').OutlineEntry[]} the outline with places in the code.
 */
export function convertViewOutline(outline, map) {
    return outline.map(entry => ({ ...entry, pos: getCodeOffsetByViewOffset(map, entry.pos) }));
}
