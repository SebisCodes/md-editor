/**
 * The coloring of LaTeX code, shared by the LaTeX editor's code view and the Markdown editor's
 * fenced `latex` and `tex` blocks: comments, commands (sectioning commands as headings),
 * environment names, math delimiters, braces and brackets, alignment tabs and macro parameters
 * each get a class of the code view.
 */

import { escapeHtml, formatSpan } from './highlight-spans.js?v=1';

/** The parts of LaTeX code that get a color, one group per kind. */
const TOKEN_PATTERN = /(%[^\n]*)|(\\(?:begin|end)\s*)(\{)([^}\n]*)(\})|(\\(?:[A-Za-z@]+\*?|.))|(\$\$?)|([{}[\]])|(&)|(#\d)/g;
/** Sectioning commands, colored as headings. */
const HEADING_COMMAND = /^\\(section|subsection|subsubsection|chapter|part|paragraph)\*?$/;

/**
 * Returns LaTeX code as HTML with a span around every colored part.
 * @param {string} code - the LaTeX code.
 * @returns {string} the HTML; its text is the code unchanged.
 */
export function highlightLatex(code) {
    let html = '';
    const pattern = new RegExp(TOKEN_PATTERN.source, 'g');
    let last = 0, match;
    while ((match = pattern.exec(code))) {
        html += escapeHtml(code.slice(last, match.index)) + highlightToken(match);
        last = pattern.lastIndex;
    }
    return html + escapeHtml(code.slice(last));
}

/**
 * Returns one matched token as colored HTML.
 * @param {RegExpExecArray} match - the match of TOKEN_PATTERN.
 * @returns {string} the token in its span.
 */
function highlightToken(match) {
    if (match[1]) return formatSpan('c', match[1]);
    if (match[2]) return formatSpan('k', match[2]) + formatSpan('p', '{') + formatSpan('e', match[4]) + formatSpan('p', '}');
    if (match[6]) return formatSpan(HEADING_COMMAND.test(match[6]) ? 'k h' : 'k', match[6]);
    if (match[7]) return formatSpan('d', match[7]);
    if (match[8]) return formatSpan('p', match[8]);
    if (match[9]) return formatSpan('a', match[9]);
    if (match[10]) return formatSpan('a', match[10]);
    return '';
}
