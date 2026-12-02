/**
 * The checks of Markdown that read the code beside the parser's result (markdown.js render()):
 * raw HTML with the HTML editor's reader (html.js), tables, and the plain text the parser left
 * as text where the writer meant markup. Every problem has its range in the code.
 *
 * addMarkdownProblems() runs these steps:
 *   1. read the raw HTML pieces (blocks and inline tags) as one HTML code, everything else as
 *      spaces and template tags in safe brace form, and keep the problems of nesting, tags and
 *      quotes;
 *   2. in the runs of plain text: a link or picture whose "(" is never closed, a reference
 *      without a definition, a $ that starts math and is never closed;
 *   3. a line that looks like a heading without the space after "#";
 *   4. tables: a separator line with another number of cells than its header (the table is
 *      shown as text) and rows with another number of cells than the header.
 */

import { parse as parseHtml } from './html.js?v=10';
import { isSectionLine } from './markdown-template.js?v=2';
import { convertTemplateTagsToBraces } from './template-tags.js?v=2';

/** The problems of the HTML reader that concern raw HTML in Markdown. */
const HTML_RULES = new Set(['never-closed', 'misnested', 'stray-end', 'tag-open', 'tag-unended', 'quote-open', 'quote-after', 'comment-open', 'attribute-twice', 'void-end', 'self-closing']);
/** A reference link "[text][label]" or "[text][]". */
const REFERENCE = /\[([^[\]\n]+)\]\[([^[\]\n]*)\]/g;
/** A line that starts a heading without a space after its "#" marks. */
const HEADING_WITHOUT_SPACE = /^( {0,3})(#{1,6})([^#\s]\S*)/;
/** A table separator line: cells of dashes with optional colons. */
const SEPARATOR_LINE = /^\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?$/;
/** The longest label quoted in a message. */
const MAX_QUOTED = 40;

/**
 * A run of code: where it starts and ends.
 * @typedef {object} CodeRun
 * @property {number} a - its start.
 * @property {number} b - its end.
 */

/**
 * Adds the problems of the checks in the header.
 * @param {import('./markdown.js').RenderEnvironment} env - the environment after parsing (htmlPieces, textRuns, references, tables).
 * @param {import('./state.js').Problem[]} problems - the problems; added to.
 * @returns {void}
 */
export function addMarkdownProblems(env, problems) {
    addHtmlProblems(env, problems);
    const runs = (env.textRuns || []).slice().sort((x, y) => x.a - y.a);
    for (const run of runs) addTextRunProblems(env, run, problems);
    addLineProblems(env, runs, problems);
    addTableProblems(env, problems);
}

/**
 * Reads the raw HTML of the code as one HTML code and adds its problems (step 1).
 * @param {import('./markdown.js').RenderEnvironment} env - the render environment.
 * @param {import('./state.js').Problem[]} problems - the problems; added to.
 * @returns {void}
 */
function addHtmlProblems(env, problems) {
    const pieces = (env.htmlPieces || []).slice().sort((x, y) => x.a - y.a);
    if (!pieces.length) return;
    const code = env.code;
    let html = '', last = 0;
    for (const piece of pieces) {
        if (piece.a < last) continue;
        html += code.slice(last, piece.a).replace(/[^\n]/g, ' ') + code.slice(piece.a, piece.b);
        last = piece.b;
    }
    html += code.slice(last).replace(/[^\n]/g, ' ');
    if (env.templateSyntax) html = convertTemplateTagsToBraces(html, env.templateSyntax);
    for (const problem of parseHtml(html, { isTemplate: Boolean(env.templateSyntax) }).problems) if (HTML_RULES.has(problem.rule)) problems.push(problem);
}

/**
 * Adds the problems of one run of plain text: links and pictures never closed, references
 * without definition, $ never closed (step 2).
 * @param {import('./markdown.js').RenderEnvironment} env - the render environment.
 * @param {CodeRun} run - the run.
 * @param {import('./state.js').Problem[]} problems - the problems; added to.
 * @returns {void}
 */
function addTextRunProblems(env, run, problems) {
    const text = env.code.slice(run.a, run.b);
    if (text.includes('](')) addOpenLinkProblems(env, run, problems);
    if (text.includes('][')) addReferenceProblems(env, run, problems);
    if (text.includes('$')) addOpenMathProblems(env, run, problems);
}

/**
 * Adds a problem for each "[text](" in a run that the parser did not read as a link: its ")" is
 * missing, or the address holds a space.
 * @param {import('./markdown.js').RenderEnvironment} env - the render environment.
 * @param {CodeRun} run - the run.
 * @param {import('./state.js').Problem[]} problems - the problems; added to.
 * @returns {void}
 */
function addOpenLinkProblems(env, run, problems) {
    const code = env.code;
    for (let at = code.indexOf('](', run.a); at >= 0 && at < run.b; at = code.indexOf('](', at + 2)) {
        const lineStart = code.lastIndexOf('\n', at) + 1, lineEnd = getLineEnd(code, at);
        const bracket = code.lastIndexOf('[', at);
        if (bracket < lineStart) continue;
        const start = code[bracket - 1] === '!' ? bracket - 1 : bracket;
        const what = start < bracket ? 'picture' : 'link';
        const label = code.slice(bracket + 1, at);
        const shown = code.slice(start, bracket + 1) + (label.length > MAX_QUOTED ? label.slice(0, MAX_QUOTED) + '…' : label) + '](';
        const close = code.indexOf(')', at);
        if (close < 0 || close > lineEnd) problems.push({ pos: start, end: lineStart + code.slice(lineStart, lineEnd).trimEnd().length, kind: 'error', rule: 'md-link-open', msg: `The ${what} ${shown} is never closed - add ) after the address` });
        else problems.push({ pos: start, end: close + 1, kind: 'warn', rule: 'md-link-space', msg: `This ${what} is shown as text - write the address without spaces (a space as %20) or in <…>` });
    }
}

/**
 * Adds a problem for each "[text][label]" in a run whose label has no definition.
 * @param {import('./markdown.js').RenderEnvironment} env - the render environment.
 * @param {CodeRun} run - the run.
 * @param {import('./state.js').Problem[]} problems - the problems; added to.
 * @returns {void}
 */
function addReferenceProblems(env, run, problems) {
    const text = env.code.slice(run.a, run.b);
    const defined = env.references || {};
    for (const match of text.matchAll(REFERENCE)) {
        const label = (match[2] || match[1]).trim();
        if (label.startsWith('^') || defined[getNormalizedLabel(label)]) continue;
        const shown = label.length > MAX_QUOTED ? label.slice(0, MAX_QUOTED) + '…' : label;
        problems.push({ pos: run.a + match.index, end: run.a + match.index + match[0].length, kind: 'warn', rule: 'md-reference-missing', msg: `The reference [${shown}] has no definition - add a line [${shown}]: address` });
    }
}

/**
 * Returns a reference label as markdown-it keys it: trimmed, white space as one space, case folded.
 * @param {string} label - the label.
 * @returns {string} the key.
 */
function getNormalizedLabel(label) {
    return label.trim().replace(/\s+/g, ' ').toLowerCase().toUpperCase();
}

/**
 * Adds a problem for each $ (or $$) in a run that would start math (no space and no digit after
 * it) but stays text: its closing $ is missing.
 * @param {import('./markdown.js').RenderEnvironment} env - the render environment.
 * @param {CodeRun} run - the run.
 * @param {import('./state.js').Problem[]} problems - the problems; added to.
 * @returns {void}
 */
function addOpenMathProblems(env, run, problems) {
    const code = env.code;
    for (let at = code.indexOf('$', run.a); at >= 0 && at < run.b; at = code.indexOf('$', at + 1)) {
        const marker = code[at + 1] === '$' ? '$$' : '$';
        const next = code[at + marker.length] || '';
        if (!next || /[\s\d$]/.test(next)) { at += marker.length - 1; continue; }
        problems.push({ pos: at, end: at + marker.length, kind: 'warn', rule: 'md-math-open', msg: `This ${marker} starts math that is never closed - add ${marker} after the formula (or write \\$ for a dollar sign)` });
        at += marker.length - 1;
    }
}

/**
 * Adds a problem for each line of plain text that starts with "#" marks and no space (step 3).
 * @param {import('./markdown.js').RenderEnvironment} env - the render environment.
 * @param {CodeRun[]} runs - the runs of plain text, sorted.
 * @param {import('./state.js').Problem[]} problems - the problems; added to.
 * @returns {void}
 */
function addLineProblems(env, runs, problems) {
    env.starts.forEach((lineStart, line) => {
        const match = HEADING_WITHOUT_SPACE.exec(getLineText(env, line));
        if (!match) return;
        const at = lineStart + match[1].length;
        if (isInRuns(runs, at)) problems.push({ pos: at, end: at + match[2].length + match[3].length, kind: 'warn', rule: 'md-heading-space', msg: `Add a space after ${match[2]} to make this line a heading` });
    });
}

/**
 * Tells whether a place lies in one of the runs of plain text.
 * @param {CodeRun[]} runs - the runs, sorted by start.
 * @param {number} place - the place.
 * @returns {boolean} true when a run holds the place.
 */
function isInRuns(runs, place) {
    let low = 0, high = runs.length - 1;
    while (low <= high) {
        const middle = (low + high) >> 1;
        if (runs[middle].b <= place) low = middle + 1;
        else if (runs[middle].a > place) high = middle - 1;
        else return true;
    }
    return false;
}

/**
 * Returns the text of a line of the code.
 * @param {import('./markdown.js').RenderEnvironment} env - the render environment.
 * @param {number} line - the line, 0-based.
 * @returns {string} the line without its line break.
 */
function getLineText(env, line) {
    const start = env.starts[line] ?? env.code.length;
    return env.code.slice(start, line + 1 < env.starts.length ? env.starts[line + 1] - 1 : env.code.length);
}

/**
 * Returns where the line of a place ends.
 * @param {string} code - the code.
 * @param {number} place - the place.
 * @returns {number} the place of the line break, or the end of the code.
 */
function getLineEnd(code, place) {
    const lineEnd = code.indexOf('\n', place);
    return lineEnd < 0 ? code.length : lineEnd;
}

/**
 * Returns the number of cells in a table row.
 * @param {string} line - the row's line of code.
 * @returns {number} the cells, split at pipes that are not escaped.
 */
function getCellCount(line) {
    return getCellStarts(line).length;
}

/**
 * Returns where each cell of a table row starts in its line, after the leading quote markers
 * and pipe.
 * @param {string} line - the row's line of code.
 * @returns {number[]} the index of each cell's first character in the line.
 */
function getCellStarts(line) {
    const lead = /^\s*(>\s?)*\s*\|?/.exec(line)[0].length;
    const body = line.slice(lead).trimEnd().replace(/(?<!\\)\|$/, '');
    const starts = [lead];
    for (let k = 0; k < body.length; k++) if (body[k] === '|' && body[k - 1] !== '\\') starts.push(lead + k + 1);
    return starts;
}

/**
 * Adds the table problems (step 4): a separator line under a header with another number of
 * cells, and rows with another number of cells than the header (the surplus cells marked, or the
 * row when it has fewer). With a template syntax a row of section tags alone holds no cells.
 * @param {import('./markdown.js').RenderEnvironment} env - the render environment.
 * @param {import('./state.js').Problem[]} problems - the problems; added to.
 * @returns {void}
 */
function addTableProblems(env, problems) {
    const runs = (env.textRuns || []).slice().sort((x, y) => x.a - y.a);
    for (let line = 1; line < env.starts.length; line++) addSeparatorProblem(env, runs, line, problems);
    for (const table of env.tables) {
        const [first, end] = table.map;
        const headerCells = getCellCount(getLineText(env, first));
        for (let line = first + 2; line < end; line++) {
            const text = getLineText(env, line);
            if (env.templateSyntax && isSectionLine(text, env.templateSyntax)) continue;
            addRowProblem(env, line, text, headerCells, problems);
        }
    }
}

/**
 * Adds a problem when a line of plain text is a separator line under a header line with pipes
 * whose number of cells differs: the parser shows both as text.
 * @param {import('./markdown.js').RenderEnvironment} env - the render environment.
 * @param {CodeRun[]} runs - the runs of plain text, sorted.
 * @param {number} line - the line, 0-based.
 * @param {import('./state.js').Problem[]} problems - the problems; added to.
 * @returns {void}
 */
function addSeparatorProblem(env, runs, line, problems) {
    const text = getLineText(env, line), header = getLineText(env, line - 1);
    const trimmed = text.trim();
    if (!trimmed.includes('|') || !trimmed.includes('-') || !SEPARATOR_LINE.test(trimmed) || !header.includes('|')) return;
    const start = env.starts[line] + (text.length - text.trimStart().length);
    if (!isInRuns(runs, start)) return;
    const cells = getCellCount(text), headerCells = getCellCount(header);
    if (cells === headerCells) return;
    problems.push({ pos: start, end: env.starts[line] + text.trimEnd().length, kind: 'warn', rule: 'md-table-separator', msg: `The separator line has ${cells} ${cells === 1 ? 'cell' : 'cells'}, the header has ${headerCells} - the table is shown as text; write one --- per column` });
}

/**
 * Adds a problem for a table row with another number of cells than the header.
 * @param {import('./markdown.js').RenderEnvironment} env - the render environment.
 * @param {number} line - the row's line, 0-based.
 * @param {string} text - the row's text.
 * @param {number} headerCells - the number of cells of the header.
 * @param {import('./state.js').Problem[]} problems - the problems; added to.
 * @returns {void}
 */
function addRowProblem(env, line, text, headerCells, problems) {
    const starts = getCellStarts(text);
    const cells = starts.length;
    if (cells === headerCells) return;
    const lineStart = env.starts[line];
    const pos = lineStart + (cells > headerCells ? starts[headerCells] : text.length - text.trimStart().length);
    problems.push({ pos, end: lineStart + text.trimEnd().length, kind: 'warn', rule: 'md-table-row', msg: `This table row has ${cells} ${cells === 1 ? 'cell' : 'cells'}, the header has ${headerCells}` });
}
