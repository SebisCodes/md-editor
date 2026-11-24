/**
 * The controls of template placeholders (?template=) in the Markdown editor: the switch between
 * the example view and the template view in the preview's bar, the note when the example view
 * could not be made, and the "Placeholders" box at the bottom of the code (template-controls.js).
 * Without a template syntax none of them is there.
 */

import { state, ui, getElement } from './state.js?v=2';
import { writeCodeRange } from './code-edit.js?v=4';
import { addHistoryStep, addPendingHistoryStep } from './history.js?v=4';
import { renderPreview } from './preview.js?v=4';
import { startViewSwitch, showViewSwitch, showViewNote, createPlaceholderBox, getListedPlaceholders } from './template-controls.js?v=2';
import { TEMPLATE_SYNTAX, getViewMode, setViewMode, isExampleViewFailed, getTemplateExamples } from './preview-views.js?v=1';

/** The box, once connected. */
let placeholderBox = null;
/** What the box lists: the examples it was drawn for, or the document's tags. */
let listedKey = null;
/** The page's template placeholders the preview and the controls were last drawn with. */
let shownExamples = null;

/**
 * Connects the switch of the views and the box; without a template syntax nothing.
 * @returns {void}
 */
export function startTemplateControls() {
    if (!TEMPLATE_SYNTAX) return;
    startViewSwitch(getElement('#view-switch'), showChosenView);
    placeholderBox = createPlaceholderBox(getElement('#placeholder-box'), {
        syntax: TEMPLATE_SYNTAX, textarea: ui.ta,
        insertText: insertCodeText,
    });
}

/**
 * Puts a text into the code as one undo step, with the selection given (the box's insertion).
 * @param {number} start - where the replaced stretch starts in the code.
 * @param {number} end - where it ends.
 * @param {string} text - the text put in its place.
 * @param {number} selectionStart - where the selection starts afterwards.
 * @param {number} selectionEnd - where it ends afterwards.
 * @returns {void}
 */
function insertCodeText(start, end, text, selectionStart, selectionEnd) {
    addPendingHistoryStep();
    writeCodeRange(start, end, text, selectionStart, selectionEnd);
    addHistoryStep();
}

/**
 * Shows a view chosen with the switch.
 * @param {string} mode - EXAMPLE_VIEW or TEMPLATE_VIEW.
 * @returns {void}
 */
function showChosenView(mode) {
    setViewMode(mode);
    renderPreview();
}

/**
 * Shows the view chosen, the note when the example view could not be made, and the
 * placeholders in the box: the page's list, else the tags of the document.
 * @returns {void}
 */
export function renderTemplateControls() {
    shownExamples = getTemplateExamples();
    if (!placeholderBox) return;
    showViewSwitch(getElement('#view-switch'), getViewMode());
    showViewNote(getElement('#view-note'), isExampleViewFailed());
    const listed = getListedPlaceholders(getTemplateExamples(), state.code, TEMPLATE_SYNTAX);
    if (listed.key === listedKey) return;
    listedKey = listed.key;
    placeholderBox.render(listed.placeholders);
}

/**
 * Draws the preview and its controls at once when the page's template placeholders differ from
 * the ones they show: a template that comes with a document (or before it) shows from the first
 * paint, in the preview and in the box.
 * @returns {void}
 */
export function updateTemplateView() {
    if (getTemplateExamples() !== shownExamples) renderPreview();
}
