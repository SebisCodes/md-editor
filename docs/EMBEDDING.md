# Embedding the Markdown Editor

The Markdown Editor can be part of your own website: in an `<iframe>`, in a window of its
own or as a read-only viewer. Your page hands it a document, hears about every change and
every save, and can let an AI deliver its results to your own server. There is no sign-up
and no key from us; any https page (and `localhost`) can embed the editor.

This page describes the whole interface. The developer page of the running site,
`https://md.giit.ch/embed/` (also `/de/embed/`, `/fr/embed/` …), explains the same with
examples, and `https://md.giit.ch/llms.txt` is a compact version for AI assistants.

In the examples, `mdeditor` is the message prefix of this editor and `"md"` its `editor`
value. The other giit editors speak the same protocol with their own prefix.

## Quick start

```html
<iframe id="ed" src="https://md.giit.ch/?embed=1" allow="clipboard-write"
        style="width:100%;height:800px;border:0"></iframe>
<script>
const ed = document.getElementById('ed');
const ORIGIN = 'https://md.giit.ch';

addEventListener('message', async event => {
  if (event.source !== ed.contentWindow || event.origin !== ORIGIN) return;
  const m = event.data;
  if (m.type === 'mdeditor:ready') {                 // the editor can take a document
    ed.contentWindow.postMessage({
      type: 'mdeditor:load',
      name: 'Flyer',
      content: await (await fetch('/docs/flyer.md')).text(),
      assets: { 'logo.png': 'data:image/png;base64,...' }   // optional pictures
    }, ORIGIN);
  }
  if (m.type === 'mdeditor:change') document.title = 'Not saved';    // a real edit
  if (m.type === 'mdeditor:save') {                  // the user clicked Save or pressed Ctrl+S
    await fetch('/api/save', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: m.name, content: m.content, assets: m.assets }) });
    document.title = 'Saved';
  }
});

// A Save button on your own page: the answer comes as mdeditor:save
function saveNow() { ed.contentWindow.postMessage({ type: 'mdeditor:get' }, ORIGIN); }
</script>
```

Always check `event.origin` and `event.source` before you trust a message. Embedded, the
editor hides the page text around it and shows a Save button.

## URL parameters

| Parameter | Meaning |
|---|---|
| `embed=1` | The reduced view for an iframe: no page text, a Save button. |
| `embed=window` | The full editor in a window of its own, opened by your page (see "Own window"). |
| `save=0` | Hides the editor's Save button, for pages with their own. Ctrl+S still sends `mdeditor:save`. |
| `viewer=1` | The read-only viewer (see "Viewer"). Works alone or with `embed`, `theme`, `src` and a document in the hash. |
| `theme=light`, `dark`, `auto` | Fixes the color theme for this page load and hides the theme switch. The visitor's own stored choice stays as it is. Other values are ignored. |
| `template=mustache`, `angle` | For templates whose placeholders your server fills in before the Markdown is used: `{{name}}`, `{{#name}} … {{/name}}` and `{{^name}} … {{/name}}`, or with `angle` `<<name>>` and `<<?name>> … <</?name>>`. The preview shows the document filled with your examples (`mdeditor:template`, see "Template placeholders" below), or with the switch "Template" the tags as text; the code view shows the tags as written. A picture or link address may hold a placeholder (`![Logo]({{logo}})`, `[Track](<<link>>)`). The list of problems reports a section left open, a stray end tag, an end tag that closes an outer section while an inner one is open, and a tag with a sign outside the syntax; a table row of section tags alone counts as no row. It holds for every document of this page load. |
| `src=<URL>` | Opens a file from an https address. Your server must allow CORS for `https://md.giit.ch`. |
| `name=<name>` | The name of the document opened with `src`. |
| `webhook=<URL>` | Sends the document to that address on Save (see "Webhook"). Only for this document and only while the page is open; it is never stored. At the top level the visitor is asked first; inside your page it works only together with `src`. |
| `auto` | With `webhook`: saves automatically a few seconds after each change. |
| `lang=<code>` | The interface language of an embedded editor, e.g. `?embed=1&lang=de`. The same as the language address `https://md.giit.ch/de/?embed=1`. |

Every parameter and the hash work the same on every language page (`/de/`, `/fr/` …). The
languages are English at `/` and de, fr, it, es, pt, nl, pl, tr, ru, uk, zh, ja, ko. A page
inside another page is never redirected to another language; it keeps the language of its
address. Nothing in a link is stored except the document itself.

### Documents in the hash

A link can carry the document itself after the `#`, the same links an AI assistant sends:

- `#b64=<base64url of the UTF-8 text>`
- `#md=<URL-encoded text>`
- `#z=<base64url of the zlib-compressed text>` (shortest)

Further options join with `&`: `file=new&name=<name>` makes a new document next to the
visitor's others, `file=<name>` changes that one, and `part=N&of=M&id=<name>` sends a long
document in several links. `mode=add` adds to the open document. See
[USAGE.md](USAGE.md#ai-assistant) for what each option does in this editor.

## Messages (postMessage)

The editor sends to `window.parent` (in an own window to `window.opener`). After your page's
first message it talks only to your page's origin and takes messages only from it. Pages
without a real origin (`null`) are ignored.

Editor to page:

| Message | Fields | Meaning |
|---|---|---|
| `mdeditor:ready` | `version: 2, editor, window` | The editor can take a document. `window` is true in an own window. |
| `mdeditor:loaded` | `id, name, target?` | After each load. Remember the `id`: later messages are about this document. `target: "new"` marks a new document from the AI, which is not yours. A load whose files break the rules gets none (see the optional fields of `mdeditor:load`). |
| `mdeditor:change` | `id, name, content, assetsChanged, assetsRemoved` | A real edit of your document (not the load itself), also an Undo back to your version. Adding, replacing or removing one of its pictures counts; the files of your `mdeditor:assets` are your page's already. |
| `mdeditor:save` | `editor, event, id, name, content, assets, assetsChanged, assetsRemoved, updated` | The user clicked Save or pressed Ctrl+S, or the answer to `get`. `assets` holds all pictures of your document as data URIs; `assetsChanged` and `assetsRemoved` name those that differ from what your page has. |
| `mdeditor:closing` | `id, name, unsaved, content?` | (own window) The window closes. Always sent; `content` only when there are unsaved changes, `id` is null before the first load. |
| `mdeditor:reload` | `id, unsaved` | F5 or Ctrl+R inside your page. The editor does not reload itself; ask the user and reload the frame if wanted. |
| `mdeditor:key-request` | `reason: "missing"` | The editor has no AI key for this session yet (see "AI through your own server"). |
| `mdeditor:ai-click` | `request, id, name` | The user pressed the AI button; only with `ai: { dialog: "page" }` (see "AI through your own server"). |
| `mdeditor:assets` | `id, added?, removed?` or `id, error` | The answer to your `mdeditor:assets`: the names of the files added and removed, or the reason the message was refused. |

Page to editor:

| Message | Fields | Meaning |
|---|---|---|
| `mdeditor:load` | `name, content, assets?, context?, hook?, ai?, from?, target?` | Opens your document. A document of the same name that came from your page before is replaced; the user's own documents never are. |
| `mdeditor:get` |  | Asks for the current state; always answered with `mdeditor:save`, also when nothing changed (`id` and `content` are null before the first load). |
| `mdeditor:save` |  | Presses Save. |
| `mdeditor:ai` | `label?, prompt?, endpoint?, key?, base?, assets?, answer?, dialog?` or `clear: true`, or `decline: true, message?` | AI through your own server; `decline` answers `mdeditor:key-request`. |
| `mdeditor:ai-click` | `request, handled` | The answer to `mdeditor:ai-click`: `handled: true` when your page shows its own AI dialog. |
| `mdeditor:template` | `placeholders, assets?` or `clear: true` | With `?template=`: your placeholders with examples and example pictures (see "Template placeholders"). |
| `mdeditor:assets` | `add?, remove?` | Adds files to your document or removes them (see "Adding and removing files"). |

Optional fields of `mdeditor:load`:

- `assets: { "<name>": "data:<type>;base64,<data>" }`: all pictures of the document; they
  replace its pictures. Files the preview cannot show are kept untouched and come back with
  save.
  The files are checked: at most 100 files and 160 MB; names of 1 to 255 characters, folders
  allowed (`img/logo.png`), with each part a name of its own (`..`, a leading `/`, `\` and control
  characters are refused); values data addresses, base64 or text, whose data can be read; the type
  by the extension: `.png`, `.jpg`, `.jpeg`, `.gif`, `.webp`, `.svg`, `.pdf`. The declared type
  may differ from the extension. An empty object or list counts as none. One file outside these
  rules keeps the document closed: the editor keeps what it shows, sends no `mdeditor:loaded` and
  tells the user.
- `context: { host, title, rules }`: plain text about your page (rules up to 2000
  characters). "Copy prompt" in the AI Assistant then tells the AI that the document belongs
  to your page and is saved back there, and includes your rules.
- `hook: { url, token, auto, assets }`: a webhook (https) for this document only, used on
  Save in addition to the message and kept in memory only. Use it to hand over a token,
  which a link must never carry. `assets: false` leaves the pictures out of the request.
- `ai: { … }`: the AI settings, the same fields as `mdeditor:ai`.
- `from: "ai"` and `target: "current" | "new"`: a result of the AI (see below).
- `template: { placeholders, assets }`: with `?template=`, the placeholders of this document with
  examples (see "Template placeholders"); `null` ends them, a load without it keeps them.

### Your document

Your document is the one your page loaded (or opened with `src`). `change`, `save`,
`closing` and `get` are only ever about it, never about other documents in the user's
browser, also when the user opens them in the editor. The AI settings and the hook from
`load` apply only while your document is open. Your document is kept in memory only: it is
never stored in the user's browser and is gone when the editor closes.

### Adding and removing files

When your server has a file for your document - for example a picture an AI uploaded through your
own site - send it into the open editor, and take a file out the same way:

```js
ed.contentWindow.postMessage({ type: 'mdeditor:assets',
  add: { 'picture-1.png': 'data:image/png;base64,...' } }, ORIGIN);
// answer: { type: 'mdeditor:assets', id, added: ['picture-1.png'] } or { type: 'mdeditor:assets', id, error }
ed.contentWindow.postMessage({ type: 'mdeditor:assets', remove: ['picture-1.png'] }, ORIGIN);
// answer: { type: 'mdeditor:assets', id, removed: ['picture-1.png'] } or { type: 'mdeditor:assets', id, error }
```

- Each file joins your document or takes the place of its file of the same name; the other files
  stay. Each name in `remove` leaves your document; `add` and `remove` may come in one message,
  and the answer then carries `added` and `removed`.
- The text stays as it is. Your page knows these files already, so they count as part of what your
  page has: `mdeditor:change` and the automatic save of a webhook stay quiet, Undo stays as it is, and
  `assetsChanged` and `assetsRemoved` name only other files. `assets` of `mdeditor:save` and of the answer to `get` carries
  them with the others.
- The files show at once in the Pictures panel, in the insert picker and in the preview, also in the
  viewer. While the user has another document open, they are stored with your document and show
  when it is open again.
- Taken: 1 to 20 files per message, base64 data URIs of PNG, JPEG, GIF, WebP or PDF under a plain
  name (letters, digits, `.`, `-`, `_`, at most 100 characters, no folder) whose extension fits the
  type (`.png`, `.jpg` or `.jpeg`, `.gif`, `.webp`, `.pdf`). At most 40 MB per message, 40 MB of
  messages waiting, and 40 MB for your document with all its files. `remove` is a list of 1 to 20
  different names of files your document has; a name may not be in `add` too. One file or name
  outside these rules refuses the whole message: the document keeps its files and the answer
  carries `error`.
- The files in `assets` of `mdeditor:load` follow the wider rules of a load (see the optional
  fields of `mdeditor:load`).
- The files are for the document of your last `mdeditor:load`: they wait for that load and are stored in
  the order you sent them, and a load you send after them waits for them. Before the first load the
  answer is `{ id: null, error }`.
- Check the type by the file's content on your server before you send a file.

### AI Assistant inside your page

Add `allow="clipboard-write"` to the iframe so "Copy prompt" can use the clipboard (without
it the editor falls back to the old copy command or shows the prompt to copy by hand). A
link from an AI cannot reach an editor inside another website, so in a frame the editor asks
the user to paste the AI's whole answer instead. Open the editor in its own window if links
should work.

## Template placeholders

With `?template=mustache` (or `angle`) your page can send the placeholders of the document with
examples, as the message `mdeditor:template` or as the field `template` of `mdeditor:load`:

```js
frame.contentWindow.postMessage({
  type: 'mdeditor:template',
  placeholders: [
    { name: 'name', kind: 'value', label: 'Name', example: 'John Doe' },
    { name: 'logo', kind: 'image', label: 'Logo', image: 'logo.png' },
    { name: 'hasNote', kind: 'section', label: 'With a note', shown: true },
    { name: 'items', kind: 'list', label: 'Items',
      fields: [ { name: 'label', label: 'Item' }, { name: 'quantity', label: 'Quantity' } ],
      rows: [ { label: 'Chair', quantity: '2' }, { label: 'Table', quantity: '1' } ] },
  ],
  assets: { 'logo.png': 'data:image/png;base64,...' },
}, 'https://md.giit.ch');
```

| Field | Meaning | Limit |
|---|---|---|
| `name` | the tag's name: a letter or `_`, then letters, digits, `_`, `.`, `-` | 60 characters |
| `kind` | `value` (the default), `image`, `section` (also for inverted sections), `list` | - |
| `label`, `description` | what the "Placeholders" box shows | 80, 300 characters |
| `example` | `value`: the example text | 2000 characters |
| `image` | `image`: the name of an example picture in `assets` | - |
| `shown` | `section`: example state, `true` or `false` | - |
| `fields`, `rows` | `list`: the placeholders of one entry, and example entries (field name to text) | 50, 50 |
| `assets` | example pictures: PNG, JPEG, GIF or WebP as base64 data addresses under plain names, still, at most 10000 pixels a side | 20 pictures, 40 MB |

- The preview shows the example view by default: sections by their example state (an inverted
  section the opposite), a list once per row, pictures from `assets`. A placeholder without an
  example shows its label in brackets (`[Name]`); a section without `shown` is shown once (an
  inverted one hidden); a list without `rows` shows one entry with the field labels. A line that
  holds only section tags (with the pipes of a table row or the `>` of a quote) is left out with
  its line break, so a section around table rows repeats the rows. The switch "Template" in the
  preview's bar shows the tags as text.
- Each example is written for its place: Markdown text gets its punctuation escaped (line breaks
  become `<br>`), a code span the text without backticks, math a `\text{…}` group, raw HTML
  entities, a link or picture address percent-escapes. An address that holds a placeholder in
  your template is never loaded, also when it is filled with an example: a picture shows the
  example picture from `assets` (or a picture of the document), else a placeholder picture, and a
  link leads to `#`. In both views a link whose address holds a placeholder leads to `#`.
- Each message replaces the list before it; `{ type: 'mdeditor:template', clear: true }` (or
  `template: null` in a load) ends it, a load without `template` keeps it. The list belongs to your
  document: other documents of the user show the labels in brackets.
- Every text is shown as text; longer texts are cut. Examples and pictures stay in memory only:
  never stored, never part of the document, never sent anywhere.
- Text copied from the template is edited in the preview as usual; text that comes from an example
  cannot be edited there, a click on it leads to its tag in the code.
- The "Placeholders" box at the bottom of the code lists label, tag and example; a click puts the
  tag at the cursor (a section around the selection) as one undo step. Without a list from your
  page it lists the tags found in the document.
- Save, `change`, `get`, the webhook, Download and every export of the code (the `.md`, the HTML
  page, the text, the ZIPs) are the template as written; print and PDF follow the view shown and
  name it in their title.

## Webhook

A webhook makes Save send the document to your server. The user sets one under "Save to
server" (the cloud button), a link sets one with `?webhook=<URL>`, and your page hands one
over in `load` as `hook: { url, token }`. On Save (Ctrl+S), or automatically after each
change if chosen, the browser sends:

```
POST <webhook URL>
Content-Type: application/json
Authorization: Bearer <token>        (only when a token is set)

{"editor": "md", "event": "save", "id": "<document id>", "name": "<name>",
 "content": "<the Markdown text>",
 "assets": {"<name>": "data:image/png;base64,..."}, "updated": "<ISO date>"}
```

`assets` holds the pictures as data URIs; for your document the body also has
`assetsChanged` and `assetsRemoved`. `hook.assets: false` leaves `assets` out.

- One request carries at most 40 MB (UTF-8 bytes). One request at a time: a save asked for
  meanwhile waits and goes next with the newest content. A server that has not answered
  after 60 seconds counts as failed.
- Your server must answer CORS requests from `https://md.giit.ch`
  (`Access-Control-Allow-Origin`, and `Access-Control-Allow-Headers: Content-Type,
  Authorization`). The request is sent without cookies and without a referrer.
- An error answer is shown to the user: `{"error": "..."}`, `{"message": "..."}` or a short
  text.
- A link never carries a token (it would end up in server logs and the browser history). For
  a public server, hand the webhook over in `load` with a token and check it:

```php
<?php
header('Access-Control-Allow-Origin: https://md.giit.ch');
header('Access-Control-Allow-Headers: Content-Type, Authorization');
header('Access-Control-Allow-Methods: POST, OPTIONS');
if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') exit;
if (($_SERVER['HTTP_AUTHORIZATION'] ?? '') !== 'Bearer SECRET') { http_response_code(403); exit; }
$data = json_decode(file_get_contents('php://input'), true);
$name = preg_replace('/[^\w\- ]/u', '_', $data['name']);
file_put_contents(__DIR__ . "/docs/$name.md", $data['content']);
echo '{"ok":true}';
```

A webhook from a link or from `load` is used only for that one document and only while the
page is open; it is never stored.

## Opening a document by HTTP POST

Another website can open a document in the editor with an ordinary form, without JavaScript:
`POST /post.php` as `application/x-www-form-urlencoded`. Use `target` to open it in an
iframe or a new tab.

```html
<form method="post" action="https://md.giit.ch/post.php?viewer=1" target="_blank">
  <input type="hidden" name="name" value="Report">
  <input type="hidden" name="b64" value="...">
  <button>Open</button>
</form>
```

| Field | Meaning |
|---|---|
| `content` | the document as UTF-8 text, or |
| `b64` | the document as base64 or base64url |
| `name` | optional; at most 80 characters are kept |
| `lang` | optional language page, e.g. `de` |

The address may carry `viewer=1`, `embed`, `save`, `theme`; any other parameter is refused.
At most 20 MB of text and 64 MB per request; pictures and files are not taken. The answer is
the editor's page with the document, or 400, 405, 413 or 415 with a short text. Without
`viewer=1` the document opens in the normal editor. Either way it is kept in memory only, is
not stored on the server, does not join "My documents" and sets no webhook.

## AI through your own server

The editor has no backend; your site keeps the keys and the results. Hand the editor your
prompt, an endpoint and a key for this editor session, in `load` as `ai: { … }` or at any
time as a message of its own:

```js
ed.contentWindow.postMessage({
  type: 'mdeditor:ai',
  label: 'My Site',
  prompt: 'Keep the [[placeholders]]. Write in German.',   // up to 8000 characters
  endpoint: 'https://your-site.com/api/ai-result',
  key: '<session key>',
  base: true,
  assets: true
}, ORIGIN);
```

Fields left out keep their value; `{ type: 'mdeditor:ai', clear: true }` ends the AI
settings and the session's key. `base: false` leaves out the editor's own instructions. The
endpoint must be https on your page's own host (with or without `www.`) or a subdomain of
it. Keys are 16 to 512 characters of `A-Z a-z 0-9 . _ ~ + / = -`.

`assets: true` says that your endpoint takes pictures. Only then the prompt lets the AI add
`"assets": {"<name>": "data:image/png;base64,<data>"}` to its POST, with the pictures that
are new or changed (PNG, JPEG, GIF, WebP or PDF; names of letters, digits, `.`, `-` and `_`,
at most 100 characters and no folder; at most 20 pictures and 40 MB). Without it the prompt
tells the AI that it cannot send pictures. An endpoint that does not take pictures should
answer a request with `assets` with an error, never with success while it drops them.

The AI dialog then shows "Connected to" your label and real host, what your page tells the
AI, and a choice: change the current document or make a new one. "Copy prompt" puts together
the editor's short instructions, your prompt (fenced and marked with your host), the current
document and how to send the result:

```
POST <endpoint>
Authorization: Bearer <key>
Content-Type: application/json

{"editor": "md", "target": "current" | "new", "name": "<short name>", "content": "<the complete Markdown text>"}
```

An AI that cannot send HTTP requests answers with a link instead, which the user pastes into
the editor. When your server has a result, your page sends `{ type: 'mdeditor:load', name,
content, from: 'ai', target }`: `target: "current"` puts it into your document (the user
sees a note, Undo takes it back, it counts as not saved yet), and `target: "new"` opens a
separate document that stays in the user's browser; its edits and saves never go to your
page. With `from: "ai"` and `target: "current"`, `assets` are added to the document's
pictures: one with the same name is replaced, all others stay.

One key per editor session: once the editor has a key it keeps it until the session ends or
`clear`, and does not take a different one. Only while it has none, "Copy prompt" sends `{
type: 'mdeditor:key-request', reason: 'missing' }`; answer with a `mdeditor:ai` message
within 5 seconds.

### Your own answer part, your own AI dialog, declining a key

- `answer` (in `ai` of `load`, or in `mdeditor:ai`): your own text for the "HOW TO ANSWER" part of
  the copied prompt, for example when your page takes the AI's answer in its own way. The
  prompt shows it fenced under `HOW TO ANSWER FROM THE WEBSITE <your host>` and carries neither
  the endpoint nor the key, so "Copy prompt" sends no `key-request`. `"none"` leaves the part
  out, `""` gives the editor's own part back, `clear` ends it with the other settings. At most
  4000 characters are kept. The AI dialog says that your site gives the answering
  instructions and shows your text together with your prompt.
- `dialog: "page"` (in `ai`): your page shows its own AI dialog. When the user presses the AI
  button while your document is open, the editor sends `{ type: 'mdeditor:ai-click', request,
  id, name }` (no content) and waits 300 ms. Answer `{ type: 'mdeditor:ai-click', request,
  handled: true }` with the same `request` to keep the editor's dialog shut; `handled: false`
  opens it at once, and without an answer it opens after the wait. `dialog: "editor"` or
  `clear` ends it.
- Declining a key: answer `mdeditor:key-request` with `{ type: 'mdeditor:ai', decline: true,
  message }` when your server gives no key, for example when the user is not logged in. The
  editor stops waiting at once, the prompt asks the AI for a link, and after copying the user
  sees `<your host>: <message>` as plain text on one line (at most 200 characters). Write
  `message` in your page's language; without it the editor shows its own note.

```js
ed.contentWindow.postMessage({ type: 'mdeditor:ai', dialog: 'page', answer: 'Reply in the chat of example.com.' }, ORIGIN);
addEventListener('message', e => {
  if (e.source !== ed.contentWindow || e.origin !== ORIGIN) return;
  const m = e.data;
  if (m.type === 'mdeditor:ai-click') {                 // the user pressed the AI button
    openMyAiDialog();
    ed.contentWindow.postMessage({ type: 'mdeditor:ai-click', request: m.request, handled: true }, ORIGIN);
  }
  if (m.type === 'mdeditor:key-request' && !loggedIn) {
    ed.contentWindow.postMessage({ type: 'mdeditor:ai', decline: true, message: 'Please log in to use the AI.' }, ORIGIN);
  }
});
```

In every prompt the document stands in a code fence one backtick longer than any run of
backticks in it, below a line that marks its text, its name and a quoted selection as data;
your texts (`prompt`, `rules`, `answer`) stand in such fences under your real host.

Key, endpoint and prompt are taken only from the page around the editor, kept in memory,
never stored and never sent by the editor itself: the key only goes into the prompt the user
copies.

Your backend should:

- make keys with at least 128 random bits and store only their hash;
- bind each key to the logged-in user, the document and this editor session, and make
  exactly one key per session;
- give the key no fixed lifetime, but keep it valid only while your open page reports the
  session (for example every minute; void it 3 minutes after the last report), and void it
  when the editor, its window or your page closes and when the user logs out;
- accept only JSON of a sensible size, keep results (and their pictures, checked by their
  content) as drafts until the user saves, and send no CORS headers on the endpoint (AIs
  call it from a server or a command line).

## Own window

```js
const win = window.open('https://md.giit.ch/?embed=window', 'mdeditor-17');   // no "noopener"
```

The full editor (not the reduced embedded view) with a Save button, in a top-level window,
so links from an AI reach it. It talks to `window.opener` exactly as an iframe talks to its
parent. Save sends `mdeditor:save` to the opener (if it is still open) and to the webhook
from `load`. Closing the window always sends `mdeditor:closing`, with `content` when there
are unsaved changes; if the opener is gone, the browser asks before closing with such
changes. When the opener closes, the AI settings (key included) and the hook from `load`
end. Calling `window.open` again with the same name reloads the window; focus the open one
instead. The site sends no Cross-Origin-Opener-Policy, so `window.opener` is kept.

## Viewer

`?viewer=1` shows only the finished document: no code, no tools, nothing can be changed, and
nothing is stored in the browser. The document comes from a link (`#b64=`, `#z=`, `?src=`),
from your page with `mdeditor:load`, or by POST to `post.php`. A webhook in the address is
ignored in the viewer. Opened directly, the viewer says that the content comes from a third
party.

```html
<iframe src="https://md.giit.ch/?viewer=1&embed=1#b64=..." style="width:100%;height:600px;border:0"></iframe>
```

## What the editor stores

The editor runs in the browser and contacts no server except the addresses the user or your
page set (webhook, `src`). It stores, in the visitor's browser only:

- `localStorage`, under keys that start with `mdeditor.`: the settings and the open
  document, the list of "My documents" and each document, the webhook the user set, the
  color theme, whether the side panel is open and the parts of a
  long link while they are collected.
- IndexedDB (database `mdeditor`): the pictures of each document.
- `sessionStorage` (this tab only): webhook tokens the user entered.

Documents, pictures, webhooks and AI settings from your page stay in memory only.
