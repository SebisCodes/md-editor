/**
 * Template placeholders in Markdown (?template=mustache or ?template=angle): what a tag means for
 * the parser and the template view of the preview. The notation, the tag finder and the section
 * check are in the shared module template-tags.js.
 *
 * In the template view a tag reads as one piece and shows as its text as written:
 *   1. in the text (paragraphs, headings, lists, tables, link texts) an inline rule takes each tag
 *      as a token of its own (a backslash before it stays a backslash), shown as its text with its
 *      place in the code; the text around it stays editable on the page, and an editable run holds
 *      no tag (markdown-places.js asks hasTemplateTagIn);
 *   2. in a link or picture destination the << and >> of an angle tag are read as private-use
 *      characters, so <<name>> stands where an address stands, as {{name}} does;
 *   3. in raw HTML each tag is escaped for HTML before the browser reads it, so it stays text in an
 *      attribute and in the text;
 *   4. in code spans and code blocks a tag stays as written; in math it becomes its text in a \text
 *      group (template-tags.js, escapeTemplateTagsAsKatexText).
 */

import { findTemplateTagAt, getTemplateTags, escapeTemplateTags } from './template-tags.js?v=2';
import { escapeHtml } from './util.js?v=4';

/** The private-use pairs that stand for << and >> of an angle tag while a destination is read. */
const DESTINATION_OPEN = '\uE002\uE002';
const DESTINATION_CLOSE = '\uE003\uE003';

/**
 * Adds the reading of template tags to the parser: the inline rule, the brace form of angle
 * tags in destinations, the renderer rule of a tag and the escaping of tags in raw HTML.
 * @param {object} parser - the markdown-it instance.
 * @param {import('./template-tags.js').TemplateSyntax} syntax - the template syntax.
 * @returns {void}
 */
export function addTemplateRules(parser, syntax) {
    parser.core.ruler.before('block', 'template_ranges', state => { state.env.templateRanges = getTemplateTags(state.env.code, syntax); });
    parser.inline.ruler.before('text', 'template_tag', (state, silent) => parseTemplateTag(state, silent, syntax));
    if (syntax.name === 'angle') addBraceFormDestinations(parser, syntax);
    const rules = parser.renderer.rules;
    /** Renders a tag as its text. @type {import('./markdown-parser.js').RendererRule} */
    rules.template_tag = (tokens, i) => renderTemplateText(tokens[i]);
    const htmlInline = rules.html_inline, htmlBlock = rules.html_block;
    /** Renders raw inline HTML with its tags as text. @type {import('./markdown-parser.js').RendererRule} */
    rules.html_inline = (tokens, i, options, env, renderer) => escapeTemplateTagsForHtml(htmlInline(tokens, i, options, env, renderer), syntax);
    /** Renders a raw HTML block with its tags as text. @type {import('./markdown-parser.js').RendererRule} */
    rules.html_block = (tokens, i, options, env, renderer) => escapeTemplateTagsForHtml(htmlBlock(tokens, i, options, env, renderer), syntax);
}

/**
 * Reads a template tag at the position (a markdown-it inline rule, placed before the text rule so
 * a tag is one token and its signs never read as Markdown or HTML). A backslash before a tag stays
 * a backslash, as it does once the server has filled the tag in.
 * @param {object} state - markdown-it's inline state.
 * @param {boolean} silent - true to test only, without pushing a token.
 * @param {import('./template-tags.js').TemplateSyntax} syntax - the template syntax.
 * @returns {boolean} true when a tag starts here.
 */
function parseTemplateTag(state, silent, syntax) {
    const hasBackslash = state.src[state.pos] === '\\';
    const tag = findTemplateTagAt(state.src, state.pos + (hasBackslash ? 1 : 0), syntax);
    if (!tag || tag.end > state.posMax) return false;
    if (!silent) {
        if (hasBackslash) state.push('text', '', 0).content = '\\';
        const token = state.push('template_tag', 'span', 0);
        token.content = state.src.slice(tag.start, tag.end);
        token.meta = { tag };
        if (hasBackslash) token._s = tag.start;
    }
    state.pos = tag.end;
    return true;
}

/**
 * Tells whether a range of the code holds a part of a template tag.
 * @param {object} env - the render environment; templateRanges holds the tags with a template syntax.
 * @param {number} start - where the range starts.
 * @param {number} end - where it ends.
 * @returns {boolean} true when a tag overlaps the range.
 */
export function hasTemplateTagIn(env, start, end) {
    return (env.templateRanges || []).some(tag => tag.start < end && start < tag.end);
}

/**
 * Lets link and picture destinations hold angle tags: the destination is read with the << and >>
 * of each tag as private-use characters (the same length), and the address it gives keeps the
 * tags as written.
 * @param {object} parser - the markdown-it instance.
 * @param {import('./template-tags.js').TemplateSyntax} syntax - the angle syntax.
 * @returns {void}
 */
function addBraceFormDestinations(parser, syntax) {
    const parseDestination = parser.helpers.parseLinkDestination;
    /**
     * Reads a link destination with the << and >> of its angle tags as private-use characters
     * (markdown-it's helper shape).
     * @param {string} source - the text.
     * @param {number} start - where the destination starts.
     * @param {number} max - where the text to read ends.
     * @returns {{ok: boolean, pos: number, str: string}} markdown-it's result, its address with the tags as written.
     */
    parser.helpers.parseLinkDestination = (source, start, max) => {
        const written = source.slice(start, max);
        if (!written.includes('<<')) return parseDestination(source, start, max);
        const readable = escapeTemplateTags(written, syntax, tag => DESTINATION_OPEN + tag.sign + tag.name + DESTINATION_CLOSE);
        const result = parseDestination(readable, 0, readable.length);
        if (!result.ok) return result;
        result.str = result.str.split(DESTINATION_OPEN).join('<<').split(DESTINATION_CLOSE).join('>>');
        result.pos += start;
        return result;
    };
}

/**
 * Returns a tag in the preview as its text as written, with its place in the code.
 * @param {object} token - the template_tag token, with its place (absP) when it is known.
 * @returns {string} the HTML of the tag's text.
 */
function renderTemplateText(token) {
    const place = token.absP != null ? ` data-md-p="${token.absP}"` : '';
    return `<span${place}>${escapeHtml(token.content)}</span>`;
}

/**
 * Escapes every tag of raw HTML for HTML, so the browser keeps it as text in an attribute or in
 * the text (an angle tag never reads as markup).
 * @param {string} html - the raw HTML.
 * @param {import('./template-tags.js').TemplateSyntax} syntax - the template syntax.
 * @returns {string} the HTML with the tags as text.
 */
function escapeTemplateTagsForHtml(html, syntax) {
    let result = '', last = 0;
    for (const tag of getTemplateTags(html, syntax)) {
        result += html.slice(last, tag.start) + escapeHtml(html.slice(tag.start, tag.end));
        last = tag.end;
    }
    return result + html.slice(last);
}

/**
 * Tells whether a line of the code holds section tags alone (besides spaces, quote markers and
 * the pipes of a table row): the server takes such a line out with its tags.
 * @param {string} line - the line.
 * @param {import('./template-tags.js').TemplateSyntax} syntax - the template syntax.
 * @returns {boolean} true for a line of section tags.
 */
export function isSectionLine(line, syntax) {
    const tags = getTemplateTags(line, syntax);
    return tags.length > 0 && tags.every(tag => tag.kind !== 'value') && /^[\s>|]*$/.test(escapeTemplateTags(line, syntax, () => ''));
}
