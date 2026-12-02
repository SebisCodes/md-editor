/**
 * The coloring of CSV code, shared by the CSV editor's code view and the Markdown editor's fenced
 * `csv` and `tsv` blocks: the HTML of a part of the text. Fields get a color by their column (six
 * colors in turn), the header row is marked, separators and quotes have their own class. Each
 * line has its own spans, so the result can be split into lines.
 */

import { escapeHtml, formatSpan } from './highlight-spans.js?v=1';

/** The number of field colors before they repeat. */
const FIELD_COLORS = 6;

/**
 * Returns the HTML of text[from, to), colored by column.
 * @param {string} text - the text with "\n" line breaks.
 * @param {number} from - the start; it must be the start of a record.
 * @param {number} to - the end.
 * @param {string} separator - the separator.
 * @param {string} quote - the quote character ("" for none).
 * @param {boolean} headerFirst - true when the first record is the header row.
 * @returns {string} the HTML; line breaks stay as "\n" between the spans.
 */
export function highlightCsv(text, from, to, separator, quote, headerFirst) {
    let out = '', i = from, column = 0, isHeader = headerFirst, fieldStart = true;
    /**
     * Adds a piece of text to the HTML in a span of a class (one span per line).
     * @param {string} className - the class, "" for none.
     * @param {string} piece - the text.
     * @returns {void}
     */
    const addPiece = (className, piece) => {
        if (!piece) return;
        out += className ? piece.split('\n').map(part => (part ? formatSpan(className, part) : '')).join('\n') : escapeHtml(piece);
    };
    while (i < to) {
        const character = text[i];
        const fieldClass = (isHeader ? 'h ' : '') + 'f' + (column % FIELD_COLORS);
        if (fieldStart && quote && character === quote) {
            i = addQuotedField(text, i, to, quote, fieldClass, addPiece);
            fieldStart = false;
            continue;
        }
        if (character === separator) { addPiece('p' + (separator === '\t' ? ' tab' : ''), character); column++; i++; fieldStart = true; continue; }
        if (character === '\n' || character === '\r') { out += character === '\n' ? '\n' : ''; i++; column = 0; isHeader = false; fieldStart = true; continue; }
        let k = i;
        while (k < to && text[k] !== separator && text[k] !== '\n' && text[k] !== '\r') k++;
        addPiece(fieldClass, text.slice(i, k));
        i = k;
        fieldStart = false;
    }
    return out;
}

/**
 * Adds a quoted field to the HTML: its quotes (doubled ones too) and its text. It reads the
 * field as it goes and returns where it stopped, as a reader does.
 * @param {string} text - the text.
 * @param {number} start - the position of the opening quote.
 * @param {number} to - the end of the part to color.
 * @param {string} quote - the quote character.
 * @param {string} fieldClass - the class of the field's text.
 * @param {function(string, string): void} addPiece - adds a piece of text in a class.
 * @returns {number} the position after the field.
 */
function addQuotedField(text, start, to, quote, fieldClass, addPiece) {
    addPiece('q', quote);
    let j = start + 1, segment = j;
    for (;;) {
        const k = text.indexOf(quote, j);
        if (k < 0 || k >= to) { addPiece(fieldClass, text.slice(segment, to)); return to; }
        if (text[k + 1] === quote) { addPiece(fieldClass, text.slice(segment, k)); addPiece('q', quote + quote); j = k + 2; segment = j; continue; }
        addPiece(fieldClass, text.slice(segment, k));
        addPiece('q', quote);
        return k + 1;
    }
}
