"""Template placeholders (?template=mustache or angle), run in Node: how the Markdown editor reads them.

    python3 tests/template_test.py

  letter    an order letter with placeholders in the text, a heading, a table with a section around
            its rows, a picture and a link destination, raw HTML, a code span, math and a comment
            (tests/letter-template.md) has no placeholder error with the syntax "mustache"; in the
            template view every tag in the text is its text with its place in the code, the text
            around it stays editable and no editable run holds a tag
  angle     the same letter in the syntax "angle" (tests/letter-template-angle.md): <<name>> reads as
            a tag, also as a link or picture destination, and never as HTML
  places    a code span keeps its tag as written, raw HTML holds its tags as text, a heading's
            title in the outline holds its tag
  math      a formula with a section tag reads for KaTeX with the option; the tags as written
            give KaTeX an error
  errors    a section left open and a stray end tag are errors at the tag
  view      the code view shows every tag as plain text of the code, without a color of its own;
            with the option off the highlighting is the plain Markdown highlighting
  off       with the option off the parser gives the plain result, the same HTML
  rows      a table row of section tags alone holds no cells; a row with a value holds cells
  example   the example view of the letter: the place of every tag (text, raw HTML, address, math,
            code span), no tag in the filled text, examples written as text for their place, list
            rows repeated as table rows without the control rows, the label in brackets without an
            example, sections by their example state, the example picture under a generated name,
            the map from copied text to the code and from filled text to its tag, and addresses that
            load only when they stand in the code apart from every tag
Needs Node."""
import base64
import html
import json
import os
import re
import subprocess
import sys
import struct
import tempfile
import zlib

HERE = os.path.dirname(os.path.abspath(__file__))
SCRIPTS = os.path.join(os.path.dirname(HERE), 'src', 'js')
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


def run_report(cases):
    """Runs tests/template/report.mjs in Node on the cases.

    Args:
        cases (list[dict]): each with `code` (str), `template` (str or None) and optional `lines` (list[str]).

    Returns:
        list[dict]: one result per case, in order.
    """
    with tempfile.NamedTemporaryFile('w', suffix='.json', delete=False, encoding='utf-8') as file:
        json.dump(cases, file)
    try:
        run = subprocess.run(['node', os.path.join(HERE, 'template', 'report.mjs'), SCRIPTS, file.name],
                             capture_output=True, text=True, timeout=120)
    finally:
        os.unlink(file.name)
    if run.returncode:
        print(run.stderr)
        sys.exit('report.mjs failed')
    return json.loads(run.stdout)


def get_plain_text(highlighted):
    """Returns the plain text of highlighted HTML.

    Args:
        highlighted (str): the HTML of the code view.

    Returns:
        str: the text with the tags removed and the entities decoded.
    """
    return html.unescape(re.sub(r'<[^>]+>', '', highlighted))


def get_tag_texts(page_html):
    """Returns the tags the preview's HTML shows as their text, each with its place in the code.

    Args:
        page_html (str): the HTML the parser renders.

    Returns:
        list[tuple[int, str]]: the place in the code and the tag as written.
    """
    return [(int(place), html.unescape(written)) for place, written in re.findall(r'<span data-md-p="(\d+)">([^<]*)</span>', page_html)]


def get_runs(page_html):
    """Returns the editable runs of text in the preview's HTML.

    Args:
        page_html (str): the HTML the parser renders.

    Returns:
        list[tuple[int, str]]: the place in the code and the text of each run.
    """
    return [(int(place), html.unescape(text)) for place, text in re.findall(r'<span class="t" data-md-s="(\d+)">([^<]*)</span>', page_html)]


def get_address(page_html, attribute):
    """Returns the first address of an attribute in the preview's HTML, its percent-encoding read back.

    Args:
        page_html (str): the HTML the parser renders.
        attribute (str): "src" or "href".

    Returns:
        str: the address, empty when there is none.
    """
    from urllib.parse import unquote
    match = re.search(attribute + r'="([^"]*)"', page_html)
    return unquote(html.unescape(match.group(1))) if match else ''


def check_letter(result, code, syntax_name, written):
    """Checks the letter template of one syntax.

    Args:
        result (dict): the case result of report.mjs.
        code (str): the template.
        syntax_name (str): "mustache" or "angle".
        written (callable): writes a tag of the syntax from a sign and a name, e.g. ('', 'logo') -> '{{logo}}'.

    Returns:
        None: the results are printed.
    """
    page = result['html']
    check_that(result['sectionProblems'] == [], f'{syntax_name}: no placeholder error (got {result["sectionProblems"]})')
    texts = get_tag_texts(page)
    check_that(all(code[place:place + len(tag)] == tag for place, tag in texts), f'{syntax_name}: every tag shown points at its tag in the code')
    shown = {tag['text'] for tag in result['tags']}
    check_that({tag for _, tag in texts} <= shown and len(texts) == 18, f'{syntax_name}: every tag of the text shows as its text ({len(texts)})')
    check_that((code.index(written('', 'city')), written('', 'city')) in texts, f'{syntax_name}: a value shows as written')
    check_that(any(tag == written('#', 'items') for _, tag in texts), f'{syntax_name}: a section tag shows as written')
    check_that('template-tag' not in page and 'data-md-tag' not in page, f'{syntax_name}: no box or mark of a tag')
    runs = get_runs(page)
    check_that(all(code[place:place + len(text)] == text for place, text in runs), f'{syntax_name}: every editable run stands in the code as shown')
    check_that(not any(tag['start'] < place + len(text) and place < tag['end'] for place, text in runs for tag in result['tags']),
               f'{syntax_name}: no editable run holds a tag')
    check_that(get_address(page, 'src') == written('', 'logo'), f'{syntax_name}: the picture destination holds the placeholder ({get_address(page, "src")})')
    check_that(get_address(page, 'href') == written('', 'trackingLink'), f'{syntax_name}: the link destination holds the placeholder')
    check_that(f'<code data-md-p="{code.index("`") + 1 - 1}">{html.escape(written("", "customerNumber"), quote=False)}</code>' in page,
               f'{syntax_name}: a code span keeps its tag as written')
    check_that(f'<p align="right">{html.escape(written("", "date"), quote=False)}</p>' in page, f'{syntax_name}: raw HTML holds its tag as text')
    check_that('Your order ' + written('', 'orderNumber') in result['outline'], f'{syntax_name}: the outline shows the heading with its tag')
    check_that(result['math'] and all(math['readable'] for math in result['math']), f'{syntax_name}: the formula reads for KaTeX')
    check_that(get_plain_text(result['highlighted']) == code, f'{syntax_name}: the highlighted text is the code')
    check_that('class="tp"' not in result['highlighted'], f'{syntax_name}: no tag has a color of its own')


with open(os.path.join(HERE, 'letter-template.md'), encoding='utf-8') as fixture:
    LETTER = fixture.read()
with open(os.path.join(HERE, 'letter-template-angle.md'), encoding='utf-8') as fixture:
    ANGLE = fixture.read()
BROKEN = 'Dear {{name}},\n\n{{#hasNote}}\nA note.\n\n{{/items}}\n'
MATH = 'The sum is ${{#items}}x_{{index}}+{{/items}}0$ in total.\n'
EDGE = 'A {{{name}}} in braces and a [reference][r].\n\n[r]: <<link>>\n'
ESCAPED = 'hi \\{{name}} end and <code>{{code}}</code>\n'
DECODED = '[x](https://example.com/{{name}}/<<name>>?a=1&amp;b=2)\n'
ROWS = ['{{#items}}', '| {{/items}} |', '> {{^hasNote}}', '| {{label}} |', 'plain text']


def build_png_address():
    """Returns a 2 x 2 PNG as a data address.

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
    rows = b''.join(b'\x00' + b'\x00\x80\x00' * 2 for _ in range(2))
    png = b'\x89PNG\r\n\x1a\n' + build_chunk(b'IHDR', struct.pack('>IIBBBBB', 2, 2, 8, 2, 0, 0, 0)) + build_chunk(b'IDAT', zlib.compress(rows)) + build_chunk(b'IEND', b'')
    return 'data:image/png;base64,' + base64.b64encode(png).decode()


EXAMPLES = {
    'placeholders': [
        {'name': 'name', 'label': 'Name', 'example': 'John Doe'},
        {'name': 'street', 'label': 'Street', 'example': '1 Main Street'},
        {'name': 'city', 'label': 'City', 'example': 'Springfield & Co_ $5 *x* `y` <b>'},
        {'name': 'date', 'label': 'Date', 'example': '1 "May" <i>'},
        {'name': 'total', 'label': 'Total', 'example': '12 % & 3_4'},
        {'name': 'customerNumber', 'label': 'Customer number', 'example': 'K-`7`'},
        {'name': 'trackingLink', 'label': 'Tracking', 'example': 'https://x.invalid/track/a b'},
        {'name': 'logo', 'kind': 'image', 'label': 'Logo', 'image': 'logo.png'},
        {'name': 'hasNote', 'kind': 'section', 'label': 'With a note', 'shown': False},
        {'name': 'items', 'kind': 'list', 'label': 'Items', 'fields': [{'name': 'label', 'label': 'Item'}, {'name': 'quantity', 'label': 'Quantity'}],
         'rows': [{'label': 'Chair', 'quantity': '2'}, {'label': 'Table | big', 'quantity': '1'}]},
    ],
    'assets': {'logo.png': build_png_address()},
}
ADDRESSES = ['https://x.invalid/track/a%20b', 'https://example.com/', 'https://example.com/a', 'https://example.com/a{{b}}', '%EE%80%80https://example.com/']
LINK_CODE = '[home](https://example.com/) and [a](https://example.com/a{{b}}) {{b}}\n'

letter, letter_off, angle, broken, math, math_off, edge, rows = run_report([
    {'code': LETTER, 'template': 'mustache'}, {'code': LETTER, 'template': None}, {'code': ANGLE, 'template': 'angle'},
    {'code': BROKEN, 'template': 'mustache'}, {'code': MATH, 'template': 'mustache'}, {'code': MATH, 'template': None},
    {'code': EDGE.replace('<<link>>', '{{link}}'), 'template': 'mustache'}, {'code': '', 'template': 'mustache', 'lines': ROWS}])
angle_edge, escaped, decoded = run_report([{'code': EDGE, 'template': 'angle'}, {'code': ESCAPED, 'template': 'mustache'}, {'code': DECODED, 'template': 'angle'}])
example, links = run_report([
    {'code': LETTER, 'template': 'mustache', 'examples': EXAMPLES, 'words': ['thank you for your order', 'John Doe  \n', 'Chair']},
    {'code': LINK_CODE, 'template': 'mustache', 'examples': {'placeholders': [{'name': 'b', 'example': ''}]}, 'addresses': ADDRESSES}])

print('-- the letter template (mustache)')
check_letter(letter, LETTER, 'mustache', lambda sign, name: '{{' + sign + name + '}}')

print('-- the letter template (angle)')
check_letter(angle, ANGLE, 'angle', lambda sign, name: '<<' + ('?' if sign == '#' else sign) + name + '>>')
check_that('&lt;&lt;city&gt;&gt;' not in re.sub(r'<code[^>]*>.*?</code>|<span data-md-p="\d+">[^<]*</span>|<!--.*?-->|<p align="right">[^<]*</p>', '', angle['html']),
           'angle: outside code, comments and raw HTML a tag shows only as its text with its place')

print('-- edge cases')
check_that('{</span><span data-md-p="3">{{name}}</span><span class="t" data-md-s="11">}' in edge['html'],
           'a tag starts at the last {{ before its name')
check_that(get_address(angle_edge['html'], 'href') == '<<link>>', 'angle: a reference definition holds the placeholder')
check_that(not any(4 < place + len(text) and place < 12 for place, text in get_runs(escaped['html'])) and len(get_tag_texts(escaped['html'])) == 2,
           'a backslash before a tag stays text, the tag shows as its text and no editable run holds it')
check_that(get_address(decoded['html'], 'href') == 'https://example.com/{{name}}/<<name>>?a=1&b=2', f'angle: a destination with an entity keeps the tag and other text as written ({get_address(decoded["html"], "href")})')

print('-- math')
check_that(math['math'][0]['readable'] and not math['math'][0]['readableAsWritten'], 'a section tag in math reads for KaTeX with the option, and the tags as written give KaTeX an error')
check_that(not math_off['math'][0]['readable'], 'option off: the formula is read as written')

print('-- placeholder errors')
expected = [(BROKEN.index('{{#hasNote}}'), 'The section {{#hasNote}} stays open - add {{/hasNote}}'),
            (BROKEN.index('{{/items}}'), '{{/items}} is a stray end tag - remove it or add {{#items}} before it')]
check_that(sorted((problem['pos'], problem['msg']) for problem in broken['sectionProblems']) == expected,
           f'a section left open and a stray end tag at their tags: {broken["sectionProblems"]}')

print('-- option off')
check_that(letter_off['html'] == letter_off['plainHtml'], 'option off: the plain parser')
check_that(letter_off['highlighted'] == letter_off['plainHighlighted'] and '"tp"' not in letter_off['highlighted'], 'option off: the plain Markdown highlighting')
check_that('<p align="right">{{date}}</p>' in letter_off['html'], 'option off: raw HTML as written')

print('-- table rows')
check_that(rows['sectionLines'] == [True, True, True, False, False], f'a row of section tags alone holds no cells ({rows["sectionLines"]})')

print('-- example view')
view = example['example']
places = {}
for tag, kind, _ in view['places']:
    places.setdefault(tag, kind)
check_that([places[tag] for tag in ('{{name}}', '{{logo}}', '{{date}}', '{{total}}', '{{customerNumber}}', '{{trackingLink}}', '{{city}}')]
           == ['html', 'address', 'html', 'math', 'code', 'address', 'text'], f'the place of each tag {view["places"][:8]}')
check_that(not re.search(r'\{\{[#^/]?[A-Za-z_]', view['text']), 'no tag stands in the filled text')
check_that('Dear John Doe,' in view['text'] and '<!-- An order letter with placeholders; the server fills them in comments too: ^John&#32;Doe.' in view['text'],
           'an example in text and in a comment')
check_that('Springfield \\& Co\\_ \\$5 \\*x\\* \\`y\\` \\<b\\>' in view['text'], 'an example in text gets its punctuation escaped')
check_that('<p align="right">^1&#32;&#34;May&#34;&#32;&#60;i&#62;</p>' in view['text'], 'an example in raw HTML is written with entities, after the mark of a fill')
check_that('{\\text{12 \\% \\& 3\\_4}}' in view['text'] and all(view['math']), f'an example in math is a \\text group KaTeX reads ({view["math"]})')
check_that('`K-7`' in view['text'], 'an example in a code span loses what would end it')
check_that('(^https://x.invalid/track/a%20b)' in view['text'], 'an example in an address is percent-escaped, after the mark of a fill')
rows = re.findall(r'^\| .* \|$', view['text'], re.M)
check_that(rows[1:] == ['| Chair | 2 | \\[price\\] |', '| Table \\| big | 1 | \\[price\\] |'], f'list rows repeat as table rows, the control rows are left out {rows}')
check_that('If you have questions' in view['text'] and '*Note:*' not in view['text'], 'a section by its example state, the inverted section the opposite')
check_that('\\[orderNumber\\]' in view['text'] and '\\[senderName\\]' in view['text'] and 'Your order [orderNumber]' in re.sub(r'<[^>]+>', '', view['html']), 'a placeholder without an example shows its label in brackets')
check_that(view['pictures'] == [['example-picture-1.png', 'data:image/png;base64,']] and '![Logo](^example-picture-1.png)' in view['text'],
           f'the example picture under a generated name {view["pictures"]}')
page_text = html.unescape(re.sub(r'<[^>]+>', '', view['html']))
check_that('Table | big' in page_text and 'Springfield & Co_ $5 *x* `y` <b>' in page_text and '<em>' not in view['html'], 'the filled text renders the examples as text')
copied, filled, row = view['words']
check_that(copied['code'] == LETTER.index('thank you for your order') and copied['copied'] == {'start': copied['code'], 'end': copied['code'] + 24},
           f'copied text leads to the same text in the code {copied}')
check_that(filled['code'] == LETTER.index('{{name}}  ') and filled['copied'] is None, f'filled text leads to its tag and is not copied text {filled}')
check_that(row['code'] == LETTER.index('{{label}}') and row['copied'] is None, f'a list row\'s value leads to its tag {row}')
check_that(links['example']['addresses'] == [False, True, False, False, False], f'an address loads only when it holds no fill and stands in the code apart from every tag {links["example"]["addresses"]}')
review = run_report([
    {'code': '![x](https://leak.invalid/{{v}})\n\n<!-- https://leak.invalid/secret -->\n', 'template': 'mustache', 'examples': {'placeholders': [{'name': 'v', 'example': 'secret'}]},
     'addresses': ['%EE%80%80secret']},
    {'code': '{{#s}}`{{/s}}{{v}}`\n', 'template': 'mustache', 'examples': {'placeholders': [{'name': 's', 'kind': 'section', 'shown': False}, {'name': 'v', 'example': '<b>owned</b>'}]}},
    {'code': '``{{v}}`\n', 'template': 'mustache', 'examples': {'placeholders': [{'name': 'v', 'example': '<b>owned</b>'}]}},
    {'code': '```\n`{{v}}\n```\n', 'template': 'mustache', 'examples': {'placeholders': [{'name': 'v', 'example': '``\n\n# INJECTED\n\n'}]}},
    {'code': '-     {{v}}\n', 'template': 'mustache', 'examples': {'placeholders': [{'name': 'v', 'example': 'first\n\n# INJECTED'}]}},
    {'code': '> {{v}}\n', 'template': 'mustache', 'examples': {'placeholders': [{'name': 'v', 'example': '    code'}]}},
    {'code': '| A | B |\n|---|---|\n| `{{v}}` | ok |\n', 'template': 'mustache', 'examples': {'placeholders': [{'name': 'v', 'example': 'a|b'}]}},
    {'code': '<details title={{v}}>text</details>\n', 'template': 'mustache', 'examples': {'placeholders': [{'name': 'v', 'example': 'hello open'}]}},
    {'code': '> [x][r]\n>\n> [r]: https://host.invalid/{{v}}\n', 'template': 'mustache', 'examples': {'placeholders': [{'name': 'v', 'example': 'a b'}]}},
    {'code': '\\{{v}}*\n', 'template': 'mustache', 'examples': {'placeholders': [{'name': 'v', 'example': '*owned'}]}},
])
print('-- example view: places that break out')
check_that(review[0]['example']['addresses'] == [False] and '%EE%80%80' not in review[0]['example']['html'].split('<!--')[0] and 'src="https://leak.invalid/secret"' in review[0]['example']['html'],
           'a filled address carries the mark of a fill, so text elsewhere in the code never lets it load')
check_that('<b>' not in review[1]['example']['html'] and '&lt;b&gt;owned' in review[1]['example']['html'], 'the place of a fill is read after sections are applied')
check_that('<b>' not in review[2]['example']['html'], 'a run of backticks that is never closed opens no code span')
check_that('<h1' not in review[3]['example']['html'], 'an example in a code block never closes it, also with a backtick of the template before it')
check_that('<h1' not in review[4]['example']['html'], 'an example in an indented code block of a list stays in it')
check_that('<pre' not in review[5]['example']['html'], 'an example at the start of a quote\'s content makes no code block')
check_that(review[6]['example']['html'].count('<td') == 2 and 'a|b' in review[6]['example']['html'], 'an example in a code span of a table keeps its cells')
check_that('<details title=hello&#32;open>' in review[7]['example']['html'], 'an example in an attribute without quotes stays one value')
check_that('href="https://host.invalid/a%20b"' in review[8]['example']['html'], 'an example in a reference definition inside a quote is an address')
check_that('<em>' not in review[9]['example']['html'], 'a backslash of the template before a fill stays a backslash, the example stays text')

print(f'\n{len(failed)} failed' if failed else '\nall passed')
sys.exit(1 if failed else 0)
