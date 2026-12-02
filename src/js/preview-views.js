/**
 * The two views of a template's preview (?template=): the example view, the template filled with
 * the page's examples (the default), and the template view, the tags shown as their text.
 *
 * renderDocument() runs these steps:
 *   1. without a template syntax, render the code as plain Markdown;
 *   2. render the template as written (the tags as their text): its problems are the list of
 *      problems in both views, and it is the template view;
 *   3. in the example view, fill the template (md-examples.js), render the filled text with the
 *      check of its addresses and lead its places back to the code; when filling fails, the
 *      template view is shown with a note.
 * The code and what is made of it (the HTML file, the text, the ZIP) are the template as written;
 * print follows the view shown and names it in its title.
 */

import { render } from './markdown.js?v=11';
import { state, areas } from './state.js?v=2';
import { getTemplateSyntax, getTemplateNameByAddress } from './template-tags.js?v=2';
import { buildViewTitle } from './template-controls.js?v=2';
import { buildMarkdownView, createReferenceCheck, convertViewPlaces, convertViewOutline, removeFillMarks } from './md-examples.js?v=3';

/** The template syntax of the placeholders the address asks for with ?template=, or null. */
export const TEMPLATE_SYNTAX = getTemplateSyntax(getTemplateNameByAddress(location.search));
/** The view that shows the template filled with the examples. */
export const EXAMPLE_VIEW = 'example';
/** The view that shows the tags as their text. */
export const TEMPLATE_VIEW = 'template';

/**
 * The state of the views.
 * @typedef {object} ViewState
 * @property {string} mode - the view chosen: EXAMPLE_VIEW or TEMPLATE_VIEW.
 * @property {boolean} failed - true when the example view could not be made and the template view is shown.
 * @property {?{code: string, assets: object, problems: import('./state.js').Problem[], outline: import('./state.js').OutlineEntry[]}} template -
 *     the problems and the outline of the last rendering of the template as written.
 */

/** @type {ViewState} */
const views = { mode: EXAMPLE_VIEW, failed: false, template: null };

/**
 * Returns the view chosen.
 * @returns {string} EXAMPLE_VIEW or TEMPLATE_VIEW.
 */
export function getViewMode() {
    return views.mode;
}

/**
 * Sets the view chosen.
 * @param {string} mode - EXAMPLE_VIEW or TEMPLATE_VIEW.
 * @returns {void}
 */
export function setViewMode(mode) {
    views.mode = mode === TEMPLATE_VIEW ? TEMPLATE_VIEW : EXAMPLE_VIEW;
}

/**
 * Tells whether the preview shows the example view.
 * @returns {boolean} true with a template syntax, the example view chosen and made.
 */
export function isExampleViewShown() {
    return Boolean(TEMPLATE_SYNTAX) && views.mode === EXAMPLE_VIEW && !views.failed;
}

/**
 * Tells whether the example view was chosen but could not be made.
 * @returns {boolean} true while the template view stands in for it.
 */
export function isExampleViewFailed() {
    return Boolean(TEMPLATE_SYNTAX) && views.mode === EXAMPLE_VIEW && views.failed;
}

/**
 * Returns the page's examples for the open document.
 * @returns {?import('./template-examples.js').TemplateExamples} the examples, null without a page or away from its document.
 */
export function getTemplateExamples() {
    return areas.sync?.getTemplate() || null;
}

/**
 * Renders the code for the preview (the steps in the header).
 * @param {string} code - the code.
 * @param {Object<string, string>} assets - the document's pictures by name.
 * @returns {import('./state.js').RenderResult} what the preview shows; with a template syntax the problems are the template's.
 */
export function renderDocument(code, assets) {
    views.failed = false;
    if (!TEMPLATE_SYNTAX) return render(code, { assets });
    if (views.mode === TEMPLATE_VIEW) return renderTemplate(code, assets);
    try {
        const view = buildMarkdownView(code, TEMPLATE_SYNTAX, getTemplateExamples());
        const result = render(view.text, { assets, references: createReferenceCheck(code, TEMPLATE_SYNTAX, view) });
        removeFillMarks(result.root);
        convertViewPlaces(result.root, view);
        return { ...result, outline: convertViewOutline(result.outline, view.map), problems: getTemplateReading(code, assets).problems };
    } catch (error) {
        console.error(error);
        views.failed = true;
        return renderTemplate(code, assets);
    }
}

/**
 * Renders the template as written, the tags as their text, and keeps its problems and outline.
 * @param {string} code - the code.
 * @param {Object<string, string>} assets - the document's pictures by name.
 * @returns {import('./state.js').RenderResult} the template view.
 */
function renderTemplate(code, assets) {
    const result = render(code, { assets, templateSyntax: TEMPLATE_SYNTAX });
    views.template = { code, assets, problems: result.problems, outline: result.outline };
    return result;
}

/**
 * Returns the problems and the outline of the template as written, kept while code and pictures
 * stay the same. A query that fills a cache.
 * @param {string} code - the code.
 * @param {Object<string, string>} assets - the document's pictures by name.
 * @returns {{problems: import('./state.js').Problem[], outline: import('./state.js').OutlineEntry[]}} the problems and the outline.
 */
function getTemplateReading(code, assets) {
    const kept = views.template;
    if (kept && kept.code === code && kept.assets === assets) return kept;
    return renderTemplate(code, assets);
}

/**
 * Returns the outline of the code as written, for the AI agent and the snippets that write code:
 * the template's while the preview shows the example view, else the preview's.
 * @returns {import('./state.js').OutlineEntry[]} the headings.
 */
export function getCodeOutline() {
    if (!isExampleViewShown()) return state.result?.outline || [];
    return getTemplateReading(state.code, state.assets).outline;
}

/**
 * Returns the page the exports of the code use (the HTML file, the text, the ZIP): the template as
 * written while the preview shows the example view, else the preview's page.
 * @param {HTMLElement} shownPage - the preview's page.
 * @returns {HTMLElement} the page to export.
 */
export function getExportPage(shownPage) {
    return isExampleViewShown() ? render(state.code, { assets: state.assets, templateSyntax: TEMPLATE_SYNTAX }).root : shownPage;
}

/**
 * Returns the title of a print of the view shown: the document's name, with a template syntax
 * followed by the view it shows.
 * @param {string} name - the document's name.
 * @returns {string} the title, e.g. "Letter (example view)".
 */
export function getViewTitle(name) {
    if (!TEMPLATE_SYNTAX) return name;
    return buildViewTitle(name, isExampleViewShown() ? EXAMPLE_VIEW : TEMPLATE_VIEW, text => areas.i18n?.translate(text) ?? text);
}
