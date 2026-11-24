"""The example view and the template view of template placeholders in the browser, through the real
postMessage path of a page around the editor.

    php -S 127.0.0.1:8192 -t src src/php/router.php          (in the project folder)
    python3 tests/template_view_test.py

EDITOR_URL=http://127.0.0.1:<port>/ runs it against another address; the host page runs on
127.0.0.1:8392. A page on its own port embeds the editor with ?embed=1&template=mustache and loads an
order letter with `template` (placeholders, examples, one example picture):
  - the example view is the default: no tag shown, examples, sections and list rows (also the rows
    of a table) applied, the label in brackets for a placeholder without an example, the example
    picture from memory;
  - an address that held a placeholder is never requested, in both views; an SVG picture is refused;
  - the switch (two buttons of one width, the focus kept) shows the template view: the tags as their
    text, no error page;
  - a click in the example view leads to the right place in the code; copied text is edited in
    place, text with an example stays read-only on the page;
  - "get" and "change" carry the template as written; the text export is the template; the print
    title names the view;
  - the "Placeholders" box is closed at the start, opens over the code without moving it, and puts
    a tag at the cursor (a section around the selection) as one undo step;
  - the side panel is closed at the start; open, it is a column at the right that narrows the
    preview and the code in the proportion of the split while the top bar and its button keep
    their place; it is the view "Edit" on narrow screens (English and German);
  - "mdeditor:template" from a window other than the page is ignored, a later message replaces the
    list, clear ends it; without ?template= nothing of this is there.
Needs Playwright for Python and Google Chrome (CHROME=<path> for another one).
"""
import base64
import json
import os
import struct
import subprocess
import sys
import tempfile
import time
import zlib
from pathlib import Path

from playwright.sync_api import sync_playwright

EDITOR = os.environ.get('EDITOR_URL', 'http://127.0.0.1:8192/')
HOST_PORT = 8392
CODE = """# Order {{orderNumber}}

Dear {{name}}, thank you.

![Logo]({{logo}})
![Remote](https://x.invalid/pic/{{id}}.png)
[Track](https://x.invalid/go/{{id}}) and [home](https://example.com/)

<span style="background:url(https://x.invalid/style/{{id}})">Styled</span> <img src="https://x.invalid/raw/{{id}}.png" alt="raw">

{{#items}}
- {{label}}: {{quantity}}
{{/items}}

{{#hasNote}}Note: {{note}}{{/hasNote}}{{^hasNote}}No note.{{/hasNote}}

Total ${{total}}$ in {{city}}, code `{{id}}`.

| Item | Quantity |
|------|---------:|
{{#items}}
| {{label}} | {{quantity}} |
{{/items}}

Plain words here.
"""
BAR_CONTROLS = ['#view-switch', '.draw-pane > .pane-header > .group', '#btn-panel']
COLUMN_WIDTHS = [1440, 1280, 1100, 900]
NARROW_WIDTHS = [860, 390, 320]
READ_BAR = """selectors => {
    const getBox = element => { const box = element.getBoundingClientRect(); return [box.x, box.y, box.width, box.height].map(Math.round); };
    const isFree = element => { const box = element.getBoundingClientRect(); const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2); return box.width > 0 && Boolean(hit) && element.contains(hit); };
    const controls = selectors.map(selector => document.querySelector(selector));
    return {
        boxes: controls.map(getBox),
        free: controls.map(control => [control, ...control.querySelectorAll('#view-switch button, #btn-panel')].every(isFree)),
        bar: getBox(document.querySelector('.draw-pane > .pane-header')),
        stage: getBox(document.querySelector('#stage')),
        panel: getBox(document.querySelector('#side-panel')),
        code: getBox(document.querySelector('.code-pane')),
        main: getBox(document.querySelector('.draw-pane')),
        work: getBox(document.querySelector('#work')),
        header: getBox(document.querySelector('.header')),
        tabsFit: [...document.querySelectorAll('#side-panel [data-itab]')].every(tab => !tab.offsetWidth || tab.scrollWidth <= tab.clientWidth),
        tabsClear: [...document.querySelectorAll('#side-panel [data-itab]')].every(tab => { const a = tab.getBoundingClientRect(), b = document.querySelector('#btn-panel').getBoundingClientRect(); return a.right <= b.left || a.left >= b.right || a.bottom <= b.top || a.top >= b.bottom; }),
        tabCount: [...document.querySelectorAll('#side-panel [data-itab]')].filter(tab => tab.offsetWidth).length,
        tabRows: (tabs => tabs.length >= 4 ? new Set(tabs.map(tab => Math.round(tab.getBoundingClientRect().top))).size : 1)([...document.querySelectorAll('#side-panel [data-itab]')].filter(tab => tab.offsetWidth)),
        tabsFree: [...document.querySelectorAll('#side-panel [data-itab]')].every(isFree),
        lang: document.documentElement.lang,
    };
}"""
failed = []


def check_that(ok, text):
    """Prints one result line and notes a failure.

    Args:
        ok (bool): True when the check holds.
        text (str): what is checked.

    Returns:
        None: the result is printed and a failure is noted.
    """
    print(('ok    ' if ok else 'FAIL  ') + text, flush=True)
    if not ok:
        failed.append(text)


def build_png_address():
    """Returns a red 4 x 3 PNG as a data address.

    Returns:
        str: the data address.
    """
    def build_chunk(kind, data):
        """Returns one PNG chunk.

        Args:
            kind (bytes): the chunk type.
            data (bytes): its data.

        Returns:
            bytes: the chunk with length and checksum.
        """
        return struct.pack('>I', len(data)) + kind + data + struct.pack('>I', zlib.crc32(kind + data) & 0xffffffff)
    rows = b''.join(b'\x00' + b'\xff\x00\x00' * 4 for _ in range(3))
    png = b'\x89PNG\r\n\x1a\n' + build_chunk(b'IHDR', struct.pack('>IIBBBBB', 4, 3, 8, 2, 0, 0, 0)) + build_chunk(b'IDAT', zlib.compress(rows)) + build_chunk(b'IEND', b'')
    return 'data:image/png;base64,' + base64.b64encode(png).decode()


TEMPLATE = {
    'placeholders': [
        {'name': 'name', 'kind': 'value', 'label': 'Name', 'example': 'John Doe'},
        {'name': 'orderNumber', 'kind': 'value', 'label': 'Order number', 'example': 'A-17'},
        {'name': 'id', 'kind': 'value', 'label': 'Id', 'example': '42'},
        {'name': 'city', 'kind': 'value', 'label': 'City', 'example': 'Springfield & Co_ $5 *x*'},
        {'name': 'total', 'kind': 'value', 'label': 'Total'},
        {'name': 'logo', 'kind': 'image', 'label': 'Logo', 'image': 'logo.png'},
        {'name': 'hasNote', 'kind': 'section', 'label': 'With a note', 'shown': False},
        {'name': 'items', 'kind': 'list', 'label': 'Items', 'fields': [{'name': 'label', 'label': 'Item'}, {'name': 'quantity', 'label': 'Quantity'}],
         'rows': [{'label': 'Chair', 'quantity': '2'}, {'label': 'Table', 'quantity': '1'}]},
    ],
    'assets': {'logo.png': build_png_address(), 'vector.svg': 'data:image/svg+xml;base64,' + base64.b64encode(b'<svg xmlns="http://www.w3.org/2000/svg"/>').decode()},
}
HOST = """<!doctype html><meta charset="utf-8"><title>host</title>
<iframe id="f" src="EDITOR?embed=1QUERY" style="width:1300px;height:820px;border:0"></iframe>
<iframe id="other" srcdoc="<p>other</p>" style="width:10px;height:10px"></iframe>
<script>
window.log = [];
const frame = document.getElementById('f');
const target = new URL(frame.src).origin;
window.sendToEditor = message => frame.contentWindow.postMessage(message, target);
addEventListener('message', event => {
  if (event.source !== frame.contentWindow) return;
  log.push(event.data);
  if (event.data.type === 'mdeditor:ready') sendToEditor({ type: 'mdeditor:load', name: 'Letter', content: CODE, template: TEMPLATE });
});
</script>"""


def get_preview_text(frame):
    """Returns the text the preview shows.

    Args:
        frame (Frame): the editor's frame.

    Returns:
        str: the preview's text.
    """
    return frame.evaluate("() => document.querySelector('#doc').innerText")


def wait_for_render(page):
    """Waits until the preview is drawn again.

    Args:
        page (Page): the host page.

    Returns:
        None: the time has passed.
    """
    page.wait_for_timeout(700)


def check_views(page, frame, requests):
    """Checks the example view, the leak rule and the template view.

    Args:
        page (Page): the host page.
        frame (Frame): the editor's frame.
        requests (list[str]): the addresses requested so far.

    Returns:
        None: the results are printed.
    """
    text = get_preview_text(frame)
    check_that('{{' not in text and 'John Doe' in text and 'Order A-17' in text, 'the example view is the default, no tag shown')
    check_that('Chair: 2' in text and 'Table: 1' in text and 'No note.' in text and 'Note:' not in text, 'list rows and sections by example state')
    rows = frame.evaluate("() => [...document.querySelectorAll('#doc table tbody tr')].map(row => row.innerText.replace(/\\s+/g, ' ').trim())")
    check_that(rows == ['Chair 2', 'Table 1'], f'the rows of a table repeat per example row, without control rows {rows}')
    check_that('[Total]' in text, 'a placeholder without an example shows its label in brackets')
    check_that('Springfield & Co_ $5 *x*' in text and '[42]' not in text and 'code 42' in text, 'special characters of an example show as text, also in a code span')
    pictures = frame.evaluate("() => [...document.querySelectorAll('#doc img')].map(i => [i.alt, i.getAttribute('src').slice(0, 22)])")
    check_that(['Logo', 'data:image/png;base64,'] in pictures, f'the example picture comes from memory {pictures}')
    check_that(all(source.startswith('data:') for _, source in pictures), f'a picture whose address holds filled text loads nothing {pictures}')
    links = frame.evaluate("() => [...document.querySelectorAll('#doc a')].map(a => a.getAttribute('href'))")
    check_that(links == ['#', 'https://example.com/'], f'a link whose address holds filled text leads to # {links}')
    styled = frame.evaluate("() => [...document.querySelectorAll('#doc [style]')].map(e => e.getAttribute('style'))")
    check_that(not any('x.invalid' in style for style in styled), f'a style address with filled text is held back {styled}')
    check_that([url for url in requests if 'x.invalid' in url] == [], 'no address that held a placeholder is requested in the example view')
    switch = frame.locator('#view-switch')
    widths = frame.evaluate("() => [...document.querySelectorAll('#view-switch [data-view-set]')].map(b => b.getBoundingClientRect().width)")
    box_before = switch.bounding_box()
    frame.locator('[data-view-set="template"]').click()
    wait_for_render(page)
    text = get_preview_text(frame)
    check_that('{{name}}' in text and '{{#hasNote}}' in text and 'John Doe' not in text, 'the template view shows the tags as their text')
    check_that('{{total}}' in text and '{{id}}' in text, 'the template view shows tags in math and code as their text')
    check_that('The preview stopped' not in text, 'the template view shows no error page')
    check_that(len(set(round(width) for width in widths)) == 1 and switch.bounding_box() == box_before, f'the switch keeps one width and its place {widths}')
    state = frame.evaluate("() => [document.activeElement.dataset.viewSet, document.querySelector('[data-view-set=template]').getAttribute('aria-checked')]")
    check_that(state == ['template', 'true'], f'the focus stays on the switch, its state is announced {state}')
    check_that([url for url in requests if 'x.invalid' in url] == [], 'no address that held a placeholder is requested in the template view')
    frame.locator('[data-view-set="example"]').click()
    wait_for_render(page)


def check_map(page, frame):
    """Checks that a click in the example view leads to the code and that filled text stays read-only.

    Args:
        page (Page): the host page.
        frame (Frame): the editor's frame.

    Returns:
        None: the results are printed.
    """
    run = frame.evaluate("() => { const r = [...document.querySelectorAll('#doc .t[data-md-s]')].find(s => s.textContent.includes('Plain words')); return r ? +r.dataset.mdS : -1; }")
    check_that(run == CODE.index('Plain words here'), f'a run of copied text keeps its place in the code ({run})')
    filled = frame.evaluate("() => [...document.querySelectorAll('#doc span')].filter(s => s.textContent.includes('John')).map(s => s.matches('.t[data-md-s]'))")
    check_that(filled and not any(filled), f'text with an example is read-only on the page {filled}')
    frame.locator('#doc .t', has_text='Plain words here').first.click()
    page.wait_for_timeout(300)
    editing = frame.evaluate("() => !!document.querySelector('#doc [contenteditable]')")
    place = frame.evaluate("() => document.querySelector('#code').selectionStart")
    check_that(editing and CODE.index('Plain words here') <= place <= CODE.index('Plain words here') + 16, f'copied text is edited in place and leads to its place in the code ({place})')
    frame.evaluate("() => { const e = document.querySelector('#doc [contenteditable]'); if (e) e.blur(); }")
    page.wait_for_timeout(300)
    frame.locator('#doc p', has_text='Dear').first.click(position={'x': 60, 'y': 5})
    page.wait_for_timeout(300)
    editing = frame.evaluate("() => { const e = document.querySelector('#doc [contenteditable]'); return e ? e.textContent : ''; }")
    place = frame.evaluate("() => document.querySelector('#code').selectionStart")
    line = CODE.index('Dear')
    check_that('John' not in editing and line <= place <= CODE.index('\n', line), f'a click on text with an example leads to its line in the code, never into the example ({place}, {editing!r})')
    frame.evaluate("() => { const e = document.querySelector('#doc [contenteditable]'); if (e) e.blur(); }")
    page.wait_for_timeout(300)


def check_exports(page, frame):
    """Checks that get, change and the text export carry the template, and the print title names the view.

    Args:
        page (Page): the host page.
        frame (Frame): the editor's frame.

    Returns:
        None: the results are printed.
    """
    page.evaluate("() => sendToEditor({ type: 'mdeditor:get' })")
    page.wait_for_timeout(500)
    saves = page.evaluate("() => log.filter(m => m.type === 'mdeditor:save')")
    check_that(saves and saves[-1]['content'] == CODE, '"get" answers with the template as written')
    text = frame.evaluate("() => window.mdEditor.templateText()")
    check_that('{{name}}' in text and 'John Doe' not in text, f'the text export is the template ({text[:60]!r})')
    frame.evaluate("""() => { window.printTitles = []; window.print = () => { printTitles.push(document.title); dispatchEvent(new Event('afterprint')); }; }""")
    frame.evaluate("() => window.mdEditor.print()")
    page.wait_for_timeout(800)
    titles = frame.evaluate('() => printTitles')
    check_that(any('Letter (example view)' in title for title in titles), f'the print title names the example view {titles[:3]}')
    printed = frame.evaluate("() => document.querySelector('#print') ? document.querySelector('#print').childElementCount : -1")
    check_that(printed == 0, f'the print copy is emptied after printing ({printed})')
    frame.locator('#code').click()
    frame.locator('#code').press('Control+End')
    frame.locator('#code').type(' ')
    page.wait_for_timeout(1200)
    changes = page.evaluate("() => log.filter(m => m.type === 'mdeditor:change')")
    check_that(changes and '{{name}}' in changes[-1]['content'] and 'John Doe' not in changes[-1]['content'], '"change" carries the template')
    frame.locator('#code').press('Backspace')
    page.wait_for_timeout(600)


def check_box(page, frame):
    """Checks the "Placeholders" box: closed at the start, opens without moving the code, inserts as one undo step.

    Args:
        page (Page): the host page.
        frame (Frame): the editor's frame.

    Returns:
        None: the results are printed.
    """
    check_that(frame.evaluate("() => document.querySelector('[data-placeholder-list]').hidden"), 'the box is closed at the start')
    code_box = frame.locator('#code').bounding_box()
    header_box = frame.locator('[data-placeholder-toggle]').bounding_box()
    frame.locator('[data-placeholder-toggle]').click()
    page.wait_for_timeout(200)
    check_that(frame.locator('#code').bounding_box() == code_box and frame.locator('[data-placeholder-toggle]').bounding_box() == header_box,
               'the box opens over the code without moving it')
    entries = frame.evaluate("() => [...document.querySelectorAll('.placeholder-entry')].map(e => [e.querySelector('.placeholder-label').textContent, e.querySelector('.placeholder-tag').textContent, e.getBoundingClientRect().height])")
    check_that(entries[0][:2] == ['Name', '{{name}}'] and len({round(entry[2]) for entry in entries}) == 1, f'label, tag and example, one height {entries[:2]}')
    before = frame.evaluate('() => document.querySelector("#code").value')
    word_start = before.index('Plain words')
    frame.evaluate(f"() => {{ const t = document.querySelector('#code'); t.focus(); t.setSelectionRange({word_start}, {word_start + 5}); }}")
    frame.locator('.placeholder-entry', has_text='{{#items}}').click()
    page.wait_for_timeout(400)
    after = frame.evaluate('() => document.querySelector("#code").value')
    selection = frame.evaluate("() => { const t = document.querySelector('#code'); return t.value.slice(t.selectionStart, t.selectionEnd); }")
    check_that('{{#items}}Plain{{/items}} words' in after and selection == 'Plain', 'a section goes around the selection, which stays selected')
    frame.evaluate("() => window.mdEditor.undo()")
    page.wait_for_timeout(300)
    check_that(frame.evaluate('() => document.querySelector("#code").value') == before, 'one undo step takes it back')
    frame.locator('[data-placeholder-toggle]').click()


def check_panel(frame):
    """Checks that the side panel is closed at the start, that opening it narrows the preview and
    that its button keeps its place.

    Args:
        frame (Frame): the editor's frame.

    Returns:
        None: the results are printed.
    """
    shown = frame.evaluate("() => getComputedStyle(document.querySelector('#side-panel')).display")
    button = frame.locator('#btn-panel')
    place = button.bounding_box()
    closed = frame.evaluate(READ_BAR, BAR_CONTROLS)
    button.click()
    frame.page.wait_for_timeout(300)
    opened = frame.evaluate("() => getComputedStyle(document.querySelector('#side-panel')).display")
    check_that(shown == 'none' and opened != 'none', f'the side panel is closed at the start and opens ({shown} -> {opened})')
    check_that(button.bounding_box() == place and is_main_view_narrowed(closed, frame.evaluate(READ_BAR, BAR_CONTROLS)), 'the open panel narrows the preview, its button stays in its place')
    button.click()


def is_main_view_narrowed(closed, opened):
    """Tells whether the open side panel is a column at the right edge of the work area and the code
    and the preview share the rest of the width in the proportion they had with the panel closed.

    Args:
        closed (dict): the boxes read by READ_BAR with the panel closed.
        opened (dict): the boxes read by READ_BAR with the panel open.

    Returns:
        bool: True when the boxes fit the side column.
    """
    work_x, _, work_width, _ = opened['work']
    panel_x, _, panel_width, _ = opened['panel']
    share = closed['code'][2] / (closed['code'][2] + closed['main'][2])
    rest = opened['code'][2] + opened['main'][2]
    return (abs(panel_x + panel_width - (work_x + work_width)) <= 1
            and abs(opened['main'][0] + opened['main'][2] - panel_x) <= 1
            and abs(rest - (work_width - 6 - panel_width)) <= 2
            and abs(opened['code'][2] - share * rest) <= 2)


def check_side_column_layout(browser):
    """Checks the side panel's column at desktop widths and the view "Edit" on narrow screens, in
    English and German.

    Args:
        browser (Browser): the browser.

    Returns:
        None: the results are printed.
    """
    for lang in ('en', 'de'):
        for width in COLUMN_WIDTHS + NARROW_WIDTHS:
            context = browser.new_context(viewport={'width': width, 'height': 900})
            page = context.new_page()
            page.goto(f'{EDITOR}?template=mustache&lang={lang}')
            page.wait_for_timeout(1500)
            if width in COLUMN_WIDTHS:
                check_side_column_at_width(page, lang, width)
            else:
                check_panel_view_at_width(page, lang, width)
            context.close()


def check_side_column_at_width(page, lang, width):
    """Checks the open side column at one desktop width: closed at the start, 290 px wide at
    the right edge, the code and the preview sharing the rest by the split, the top bar
    and the button in place and size, every tab label inside its tab, the bar's controls and the panel's tabs uncovered, the view
    switch usable, and every box back in place once it closes.

    Args:
        page (Page): the editor's page.
        lang (str): the interface language.
        width (int): the width of the window in pixels.

    Returns:
        None: the results are printed.
    """
    label = f'{lang} {width} px'
    closed = page.evaluate(READ_BAR, BAR_CONTROLS)
    check_that(closed['lang'] == lang, f'{label}: the interface is in {lang}')
    check_that(closed['panel'][2] == 0 and page.locator('#btn-panel').get_attribute('aria-expanded') == 'false', f'{label}: the side panel is closed at the start')
    page.locator('#btn-panel').click()
    page.wait_for_timeout(300)
    opened = page.evaluate(READ_BAR, BAR_CONTROLS)
    column_width = 290
    check_that(opened['panel'][2] == column_width, f'{label}: the open side panel is {column_width} px wide ({opened["panel"]})')
    check_that(is_main_view_narrowed(closed, opened), f'{label}: the side panel is a column at the right that narrows the preview and the code by the split {opened["code"]} {opened["main"]} {opened["panel"]}')
    check_that(opened['boxes'][-1] == closed['boxes'][-1] and opened['header'] == closed['header'], f'{label}: the button and the top bar keep their place and size')
    check_that(opened['tabsFit'] and opened['tabsClear'], f'{label}: every tab label of the side panel fits its tab, clear of the button')
    check_that(opened['tabRows'] in (1, 2) and (opened['tabRows'] == 2) == (opened['tabCount'] >= 4), f'{label}: four tabs stand in two rows of two ({opened["tabRows"]} rows)')
    check_that(all(opened['free']) and opened['tabsFree'], f'{label}: the bar\'s controls and the panel\'s tabs stay uncovered while the panel is open {opened["free"]} tabs {opened["tabsFree"]}')
    page.locator('[data-view-set="template"]').click()
    page.wait_for_timeout(300)
    switched = page.locator('[data-view-set="template"]').get_attribute('aria-checked') == 'true'
    page.locator('[data-view-set="example"]').click()
    page.wait_for_timeout(300)
    check_that(switched and page.locator('#btn-panel').get_attribute('aria-expanded') == 'true', f'{label}: the view switch works while the panel is open')
    page.locator('#btn-panel').click()
    page.wait_for_timeout(300)
    again = page.evaluate(READ_BAR, BAR_CONTROLS)
    check_that(again['boxes'] == closed['boxes'] and again['main'] == closed['main'] and again['code'] == closed['code'], f'{label}: closing the panel gives the preview its width back')


def check_panel_view_at_width(page, lang, width):
    """Checks a narrow screen: the side panel's button hidden, the side panel the view "Edit" in the flow of the page.

    Args:
        page (Page): the editor's page.
        lang (str): the interface language.
        width (int): the width of the window in pixels.

    Returns:
        None: the results are printed.
    """
    label = f'{lang} {width} px'
    switch_free = page.evaluate(READ_BAR, BAR_CONTROLS[:1])['free'][0]
    check_that(not page.locator('#btn-panel').is_visible() and switch_free, f'{label}: the side panel\'s button hidden, the view switch in the preview\'s bar')
    overflow = page.evaluate("() => document.documentElement.scrollWidth - document.documentElement.clientWidth")
    check_that(overflow <= 0, f'{label}: the page does not scroll sideways ({overflow})')
    page.locator('[data-pane="properties"]').click()
    page.wait_for_timeout(300)
    panel = page.evaluate("() => { const style = getComputedStyle(document.querySelector('#side-panel')); return [style.display, style.position]; }")
    check_that(panel[0] == 'flex' and panel[1] != 'absolute', f'{label}: the side panel is the view "Edit" in the flow of the page {panel}')


def check_messages(page, frame):
    """Checks the template messages: another window ignored, a later list replaces, clear ends it.

    Args:
        page (Page): the host page.
        frame (Frame): the editor's frame.

    Returns:
        None: the results are printed.
    """
    other = {'type': 'mdeditor:template', 'placeholders': [{'name': 'name', 'kind': 'value', 'example': 'Mallory'}]}
    page.evaluate("message => document.getElementById('other').contentWindow.eval(`parent.frames[0].postMessage(${JSON.stringify(message)}, '*')`)", other)
    wait_for_render(page)
    check_that('Mallory' not in get_preview_text(frame), 'a template message from another window is ignored')
    page.evaluate("message => sendToEditor(message)", {'type': 'mdeditor:template', 'placeholders': [{'name': 'name', 'kind': 'value', 'label': 'Name', 'example': 'Jane Roe'}]})
    wait_for_render(page)
    text = get_preview_text(frame)
    check_that('Jane Roe' in text and 'Order A-17' not in text and '[orderNumber]' in text, 'a later message replaces the list')
    page.evaluate("message => sendToEditor(message)", {'type': 'mdeditor:template', 'clear': True})
    wait_for_render(page)
    text = get_preview_text(frame)
    check_that('Jane Roe' not in text and '[name]' in text, 'clear ends the examples; the tags of the document stay as labels')


def check_editor(browser, folder):
    """Runs the checks with the option and without it.

    Args:
        browser (Browser): the browser.
        folder (str): the folder the host pages are written to.

    Returns:
        None: the results are printed.
    """
    for query, name in (('&template=mustache', 'md.html'), ('', 'md-off.html')):
        html = HOST.replace('EDITOR', EDITOR).replace('QUERY', query)
        html = html.replace('CODE', json.dumps(CODE).replace('</', '<\\/')).replace('TEMPLATE', json.dumps(TEMPLATE))
        Path(folder, name).write_text(html, encoding='utf-8')
    context = browser.new_context(viewport={'width': 1400, 'height': 900})
    requests = []
    context.on('request', lambda request: requests.append(request.url))
    page = context.new_page()
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.goto(f'http://127.0.0.1:{HOST_PORT}/md.html')
    page.wait_for_timeout(3000)
    frame = page.frames[1]
    check_views(page, frame, requests)
    check_map(page, frame)
    check_box(page, frame)
    check_panel(frame)
    check_exports(page, frame)
    check_messages(page, frame)
    check_that(errors == [], f'no script errors {errors}')
    page.goto(f'http://127.0.0.1:{HOST_PORT}/md-off.html')
    page.wait_for_timeout(2500)
    frame = page.frames[1]
    visible = frame.evaluate("() => ['#view-switch', '#placeholder-box', '#view-note'].map(s => getComputedStyle(document.querySelector(s)).display)")
    check_that(visible == ['none', 'none', 'none'], f'option off: no switch, no box, no note {visible}')
    check_that('{{name}}' in get_preview_text(frame), 'option off: the preview as before')
    check_that([url for url in requests if 'x.invalid' in url] == [], 'option off: no address that holds a placeholder is requested')
    context.close()


def main():
    """Runs the checks.

    Returns:
        None: the process ends with 1 when a check failed.
    """
    with tempfile.TemporaryDirectory() as folder:
        server = subprocess.Popen([sys.executable, '-m', 'http.server', str(HOST_PORT), '--bind', '127.0.0.1', '-d', folder],
                                  stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        time.sleep(0.8)
        try:
            with sync_playwright() as playwright:
                browser = playwright.chromium.launch(executable_path=os.environ.get('CHROME', '/usr/bin/google-chrome'), headless=True)
                check_editor(browser, folder)
                check_side_column_layout(browser)
                browser.close()
        finally:
            server.terminate()
    print(f'\n{len(failed)} failed' if failed else '\nall passed')
    sys.exit(1 if failed else 0)


main()
