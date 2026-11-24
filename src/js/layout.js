/**
 * The layout of the work area: the splitter between code and preview (dragged or moved with the
 * arrow keys, remembered), the views on narrow screens (code, preview, side panel), the side panel
 * (a drawer on the desktop, closed at the start) and its tabs (Insert, Pictures, Outline), and the
 * close buttons of the dialogs.
 */

import { state, ui, getElement, getElements, getClamped } from './state.js?v=2';
import { openDialog } from './dialogs.js?v=5';
import { saveToStorage } from './storage.js?v=5';
import { syncScroll } from './code-view.js?v=5';
import { renderPictures } from './pictures-panel.js?v=5';

/** The smallest and largest share of the width the code takes. */
const MIN_SPLIT = 0.15;
const MAX_SPLIT = 0.85;
/** How far an arrow key moves the splitter, as a share of the width. */
const SPLIT_STEP = 0.03;
const FRACTION_DIGITS = 4;

const splitter = getElement('#splitter');

/**
 * Shows the split between code and preview.
 * @returns {void}
 */
export function showSplit() {
    ui.work.style.setProperty('--code-fr', state.split.toFixed(FRACTION_DIGITS) + 'fr');
    ui.work.style.setProperty('--view-fr', (1 - state.split).toFixed(FRACTION_DIGITS) + 'fr');
}

/**
 * Connects the splitter: dragged with the pointer or moved with the arrow keys.
 * @returns {void}
 */
export function startLayout() {
    splitter.addEventListener('pointerdown', startSplitDrag);
    splitter.addEventListener('keydown', event => {
        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
        state.split = getClamped(state.split + (event.key === 'ArrowLeft' ? -SPLIT_STEP : SPLIT_STEP), MIN_SPLIT, MAX_SPLIT);
        showSplit(); saveToStorage();
    });
}

/**
 * Moves the splitter with the pointer until it is released, then stores the split (a
 * pointerdown handler).
 * @param {PointerEvent} event - the press on the splitter.
 * @returns {void}
 */
function startSplitDrag(event) {
    splitter.setPointerCapture(event.pointerId);
    const box = ui.work.getBoundingClientRect();
    const available = box.width - splitter.offsetWidth;
    /**
     * Follows the pointer.
     * @param {PointerEvent} moveEvent - the movement.
     * @returns {void}
     */
    const moveSplit = moveEvent => { state.split = getClamped((moveEvent.clientX - box.left) / available, MIN_SPLIT, MAX_SPLIT); showSplit(); };
    /**
     * Ends the drag and stores the split.
     * @returns {void}
     */
    const stopSplitDrag = () => { splitter.removeEventListener('pointermove', moveSplit); splitter.removeEventListener('pointerup', stopSplitDrag); saveToStorage(); };
    splitter.addEventListener('pointermove', moveSplit);
    splitter.addEventListener('pointerup', stopSplitDrag);
}

/**
 * Shows one view on a narrow screen.
 * @param {string} pane - "code", "draw" (the preview) or "properties" (the side panel).
 * @returns {void}
 */
export function showPane(pane) {
    ui.work.dataset.show = pane;
    getElements('[data-pane]').forEach(button => button.setAttribute('aria-selected', String(button.dataset.pane === pane)));
    requestAnimationFrame(() => { if (pane === 'code') syncScroll(); });
}

/**
 * Opens or closes the side panel's drawer.
 * @param {boolean} isOpen - true to open it.
 * @returns {void}
 */
export function showSidePanel(isOpen) {
    ui.work.dataset.panel = isOpen ? 'open' : 'closed';
    getElement('#btn-panel').setAttribute('aria-expanded', String(isOpen));
}

/**
 * Closes the side panel's drawer with Escape inside it and puts the focus on its button.
 * @param {KeyboardEvent} event - the key in the side panel.
 * @returns {void}
 */
function closeSidePanelOnEscape(event) {
    if (event.key !== 'Escape' || ui.work.dataset.panel !== 'open' || event.target.closest('dialog')) return;
    showSidePanel(false);
    getElement('#btn-panel').focus();
}

/**
 * Connects the view buttons of narrow screens, the side panel's button, the tabs of the side
 * panel and the drawer's place below the preview's bar.
 * @returns {void}
 */
export function startPanelTabs() {
    getElements('[data-pane]').forEach(button => button.addEventListener('click', () => showPane(button.dataset.pane)));
    getElements('[data-itab]').forEach(button => button.addEventListener('click', () => showPanelTab(button)));
    showSidePanel(false);
    getElement('#btn-panel').addEventListener('click', () => showSidePanel(ui.work.dataset.panel !== 'open'));
    getElement('#side-panel').addEventListener('keydown', closeSidePanelOnEscape);
    watchPreviewBarHeight();
}

/**
 * Keeps the height of the preview's bar as --preview-bar on the work area: the side panel's
 * drawer starts below the bar, so the bar's controls stay in view and usable while it is open.
 * The bar is taller when its controls wrap (narrow work area, long labels of a language).
 * @returns {void}
 */
function watchPreviewBarHeight() {
    const bar = getElement('.draw-pane > .pane-header');
    const observer = new ResizeObserver(() => ui.work.style.setProperty('--preview-bar', bar.offsetHeight + 'px'));
    observer.observe(bar);
}

/**
 * Shows a tab of the side panel; the Pictures tab is drawn when it opens.
 * @param {HTMLElement} tabButton - the tab's button.
 * @returns {void}
 */
function showPanelTab(tabButton) {
    getElements('[data-itab]').forEach(button => button.setAttribute('aria-selected', String(button === tabButton)));
    ui.insert.hidden = tabButton.dataset.itab !== 'insert';
    ui.pictures.hidden = tabButton.dataset.itab !== 'pictures';
    if (!ui.pictures.hidden) renderPictures();
    getElement('#tree-wrap').hidden = tabButton.dataset.itab !== 'structure';
}

/**
 * Connects the close buttons of the dialogs, a click beside a dialog, and the help button.
 * @returns {void}
 */
export function startDialogs() {
    getElements('dialog [data-close]').forEach(button => button.addEventListener('click', () => button.closest('dialog').close()));
    getElements('dialog').forEach(dialog => dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); }));
    getElement('#btn-help').addEventListener('click', () => openDialog(getElement('#help')));
}
