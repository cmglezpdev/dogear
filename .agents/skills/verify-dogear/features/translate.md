# Translation

The reader selects text in a book, chooses `Translate` and reads the translation in the same popover. A section of Settings holds the language, the AI provider, its API key and the model that translates. Dogear asks the provider about the key, encrypts it, and from then on shows only its last four characters. Every provider except Local and Custom starts with a model, so a new key works at once. Local needs no key. It uses the models of Ollama and LM Studio on this computer.

## Sub-features

- `translate-text` translates the selected text of a PDF or an EPUB, or a saved highlight, in its popover.
- `translate-once` translates to another language typed in the popover, and the setting stays.
- `translate-copy` copies the translation. `Back` returns to the colours and to a comment that is not saved.
- `translate-cancel` ends the request with Escape, `Close`, `Back`, another selection or another view.
- `translate-missing` says which of the language, the key and the model is missing, and opens Settings.
- `translate-failed` says why the provider gave no translation, and tries again. A selection of more than 5,000 characters is never sent.
- `translate-language` saves the language in Settings. It is free text.
- `translate-provider` chooses one of six providers, each with its icon.
- `translate-save` checks a key with its provider and saves it. Each provider keeps its own key.
- `translate-refused` saves nothing when the provider refuses the key, and names the provider.
- `translate-unchecked` saves a key that could not be checked, and says so.
- `translate-custom` takes the base URL of any OpenAI-compatible API, and asks for the key again when the URL changes.
- `translate-replace` replaces a saved key, or cancels and keeps it.
- `translate-remove` deletes a key from disk.
- `translate-unreadable` says that the saved keys could not be read, and reads them again.
- `translate-local` finds the app that runs on this computer, lists its models, and says how to start one.
- `translate-model` chooses a model from the provider's list, newest first, by name or ID. Each provider keeps its own.
- `translate-model-typed` takes the ID of a model that is not in the list.
- `translate-model-failed` says why a list cannot load, and tries again.

## How to get to it (user POV)

- In a book, select text with the mouse or click a highlight, then choose `Translate` in the popover. Sticky notes and ink have no such button.
- In the library, choose the gear icon (`Settings`) and scroll to `Translation`.
- `Get a key` opens the provider's page in the browser. Custom has none.

## Driving it with control-dogear

Preconditions:

- The library is visible, and `<data>/keys.json` does not exist.
- A local server stands in for the provider. Save this as `provider.mjs` in the scratchpad and run it in the background with `node provider.mjs 48114`. It accepts one key, never answers `sk-hang-0000`, and refuses the rest. It lists three models, and fails while a file named `down` exists next to the script. It translates any text to `[<language>] <text>`, except that `Slow` never gets an answer, `Credits` gets a 402 and `Refused` a 401. It prints each request, and `closed` when the app ends one.

```js
import { existsSync } from 'node:fs'
import { createServer } from 'node:http'

const data = [
  { id: 'anthropic/claude-haiku-5.5', created: 100 },
  { id: 'openai/gpt-6.1-sol', created: 200 },
  { id: 'morph/morph-v3-fast', created: 300 },
]

const failures = {
  Credits: [402, 'Add credits to go on.'],
  Refused: [401, 'Bad key.'],
}

function translate(body, response) {
  const [system, user] = JSON.parse(body).messages
  const language = /this language: (.+?)\. /.exec(system.content)[1]

  if (language === 'Slow') return response.on('close', () => console.log('closed'))

  const [status, message] = failures[language] ?? [200]

  response.writeHead(status).end(
    JSON.stringify({
      error: message && { message },
      choices: [
        {
          message: { role: 'assistant', content: `[${language}] ${user.content}` },
          finish_reason: 'stop',
        },
      ],
    }),
  )
}

createServer(async (request, response) => {
  const key = request.headers.authorization
  let body = ''

  for await (const part of request) body += part

  console.log(request.method, request.url, key, body)

  if (request.method === 'POST') return translate(body, response)

  if (key === 'Bearer sk-hang-0000') return

  if (existsSync(new URL('down', import.meta.url))) return response.writeHead(500).end()

  response
    .writeHead(key === 'Bearer sk-good-key-4f9c' ? 200 : 401)
    .end(JSON.stringify({ data }))
}).listen(Number(process.argv[2]), '127.0.0.1')
```

- **Open.** Run `dg click --role button --name Settings --exact`, `dg wait --role radio --name "Vercel AI Gateway"`, `dg wait --role textbox --name "API key"` (the key form loads after the radios), then `dg snapshot --path translate/00-no-key.aria.yml`. The radio group `Provider` has `Vercel AI Gateway` (checked), `OpenRouter`, `OpenAI`, `Anthropic`, `Local` and `Custom`. Above it is the empty textbox `Translate to`. Below it are the textbox `API key`, the link `Get a key` and the button `Save`.
- **Refused by a real provider.** Run `dg click --role radio --name OpenAI`, `dg fill --css '#provider-key' --value sk-not-a-real-key-0000`, `dg click --role button --name Save --exact`, then `dg wait --role alert --contains "OpenAI refused this key. Check it and try again." --timeout 15000`. `<data>/keys.json` still does not exist. When the section says `The key is saved, but it could not be checked.` instead, OpenAI did not answer: run `dg click --role button --name Remove --exact`, report the step as not verified, and go on. The other three fixed providers answer the same way with their own name.
- **Custom.** Run `dg click --role radio --name Custom`, `dg fill --css '#provider-url' --value http://127.0.0.1:48114/v1/`, `dg fill --css '#provider-key' --value sk-good-key-4f9c`, `dg click --role button --name Save --exact`, then `dg wait --text "Key that ends in 4f9c"`. The section shows `•••• 4f9c`, `Replace` and `Remove`, and the URL has no trailing slash. The server printed `GET /v1/models` twice, for the check and for the list. Run `dg screenshot --css 'section[aria-label=Translation]' --path translate/01-saved.png`.
- **It is encrypted.** `ls -l <data>/keys.json` shows `-rw-------`. The file holds `sealed`, `lastFour` and `baseUrl`, and `grep -r sk-good-key <data>` finds nothing. `dg db "SELECT value FROM settings"` holds `"translation":{"language":null,"provider":"custom","choices":{}}` and no key.
- **Choose a model.** Run `dg click --role button --name '/^Model:/'` and `dg screenshot --path translate/02-models.png`. The list has `morph/morph-v3-fast` first, with the initials `Mo`, then the OpenAI and Anthropic models with their logos. Run `dg press --key h`, then the rest of `haiku`, and `dg press --key Enter`. The list closes, and the button shows `anthropic/claude-haiku-5.5` with its logo. `dg db "SELECT value FROM settings"` holds `"choices":{"custom":{"model":"anthropic/claude-haiku-5.5","effort":null}}`.
- **Type an ID.** Open the list again and run `dg fill --role combobox --name "Search models" --value llama-4`. The only row is `Use "llama-4"`. Click it, and the button shows `llama-4` with the Meta logo.
- **It persists.** Run `dg relaunch`, open Settings again, then `dg wait --text "Key that ends in 4f9c"`. The button of the model shows `llama-4`.
- **A list that cannot load.** Create the file `down`, then run `dg relaunch` and open Settings and the list. `dg wait --role alert --contains "did not answer with a list of models"` passes, and the button still shows `llama-4`. Delete `down`, run `dg click --role button --name "Try again"`, and `dg wait --role option --count 3`.
- **Language.** Run `dg fill --css '#translation-language' --value Spanish` and `dg press --key Enter`. `dg db "SELECT value FROM settings"` holds `"language":"Spanish"`. An empty field stores `null`, and the field also saves when it loses the focus.
- **Translate in a PDF.** Go to the library, import and open `walk.pdf`, then run `dg select-text --in '[data-page="1"] .textLayer' --text "Pagina 1: El jardin de las palabras" --exact`. The server printed no `POST` yet. Run `dg click --role button --name Translate --exact`, then `dg wait --role dialog --name Translation --contains "[Spanish] Pagina 1: El jardin de las palabras"`. The server printed one `POST /v1/chat/completions`, and its body has that line, the instructions and no other text of the book. The phrase stays selected on the page. Run `dg screenshot --path translate/03-pdf.png`.
- **Another language once.** Run `dg fill --css '#translate-to' --value English`, `dg press --key Enter`, then `dg wait --role dialog --name Translation --contains "[English]"`. The stored language is still `Spanish`.
- **Cancel.** Run `dg fill --css '#translate-to' --value Slow`, `dg press --key Enter`, and `dg screenshot --path translate/04-waiting.png`: two grey bars. Run `dg press --key Escape`. The popover closes and the server prints `closed`. Repeat with `Close`, with `Back`, and by selecting another line.
- **Failures.** Translate again and type `Credits`: the alert reads `127.0.0.1:48114 says: Add credits to go on.`, with `Try again`. Type `Refused`: `127.0.0.1:48114 refused the saved API key. Replace it in Settings.`, with `Open Settings` too. `Open Settings` closes the book, and opening it again returns to the same page, with nothing selected. Stop the server, select the line and choose `Translate`: `Dogear could not reach 127.0.0.1:48114.` Start it again.
- **Back keeps the comment.** Select the line, run `dg click --role button --name "Add comment" --exact`, type a comment, choose `Translate`, then `Back`. The comment is still there, and `Save` stores it. Click the highlight: its popover has `Save`, `Translate`, `Delete` and `Close` in one row.
- **Translate in an EPUB.** Open `garden.epub`, run `dg select-text --frame epub --role heading --name "El umbral" --exact`, `dg click --role button --name Translate --exact`, then `dg wait --role dialog --name Translation --contains "[Spanish] El umbral"`.
- **Replace, refused and not checked.** Go back to Settings with `Library` and the gear. Run `dg click --role button --name Replace`, fill `#provider-key` with `sk-wrong-0000` and press Enter with `dg press --key Enter`. The alert names `127.0.0.1:48114`, and `dg click --role button --name Cancel` brings `•••• 4f9c` back. Choose `Replace` again and save `sk-hang-0000`: the button reads `Checking…`, and after 10 s `dg wait --text "The key is saved, but it could not be checked." --timeout 15000` passes. That key is saved: the row now shows `•••• 0000`, and the model list cannot load.
- **Change the URL.** Run `dg fill --css '#provider-url' --value https://example.com/v1`. The saved key gives way to an empty `API key` field and `Paste the key for the new URL. The saved key works only with the old one.` `dg click --role button --name Cancel` brings back the old URL and the saved key, `•••• 0000`. The server received nothing.
- **Remove.** Run `dg click --role button --name Remove --exact`. The `Model` row goes away. The `API key` field is empty again and `<data>/keys.json` is `{}`.
- **Keys that cannot be read.** Run `rm <data>/keys.json && mkdir <data>/keys.json`, then `dg relaunch`. A toast ends in `Dogear cannot read its saved keys.` In Settings the `API key` row says `Dogear could not read the saved keys.` Run `rmdir <data>/keys.json` and `dg click --role button --name "Try again"`. The empty `API key` field is back.
- **Local.** Follow "Local" below.
- **Light and dark.** Save `http://127.0.0.1:48114/v1/` and `sk-good-key-4f9c` again, so the `Model` row is back. Follow the `dg run` step in the Gotchas of [Appearance](./appearance.md) and take a screenshot of the section and of the open list in each app theme. Every icon is clear. Do the same for the translation, the waiting bars and a failure, in a PDF and in an EPUB.
- **Something is missing.** In a new session, translate a phrase: the field `To` is empty and has the focus, and the popover says `Type a language, or set one in Settings.` Type `Spanish` and press Return: `To translate, choose an AI provider and add its API key.`
- **No errors.** Run `dg errors`, then stop the server.

## Local

This computer can have a real Ollama or LM Studio, and a proof must not depend on it. So two fake ones take their place. It reaches into main, so say it in the report.

Save this as `local.mjs` and run it in the background with `node local.mjs 48115`. An app runs while its file, `ollama` or `lmstudio`, exists next to the script. The file holds the names of its models, one per line.

```js
import { existsSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'

createServer(async (request, response) => {
  const [, port, ...path] = request.url.split('/')
  const app = port === '11434' ? 'ollama' : 'lmstudio'
  const file = new URL(app, import.meta.url)
  let body = ''

  for await (const part of request) body += part

  console.log(app, request.method, path.join('/'), request.headers.authorization, body)

  if (!existsSync(file)) return response.destroy()

  const names = readFileSync(file, 'utf8').split('\n').filter(Boolean)

  if (request.method === 'GET')
    return response.end(
      JSON.stringify({
        models: names.map((name) =>
          app === 'ollama'
            ? { name, capabilities: ['completion'] }
            : { key: name, type: 'llm', display_name: name },
        ),
      }),
    )

  const content = `${app}: ${JSON.parse(body).messages[1].content}`

  response.end(
    JSON.stringify({ choices: [{ message: { role: 'assistant', content }, finish_reason: 'stop' }] }),
  )
}).listen(Number(process.argv[2]), '127.0.0.1')
```

Save this as `use-local.mjs` and run `dg run use-local.mjs` after every `launch` or `relaunch`. It redirects only the ports of the two apps, so the Custom server still answers.

```js
export default ({ app }) =>
  app.evaluate(() => {
    const real = globalThis.fetch

    globalThis.fetch = (url, init) => {
      const { port, pathname } = new URL(String(url))

      return ['11434', '1234'].includes(port)
        ? real(`http://127.0.0.1:48115/${port}${pathname}`, init)
        : real(url, init)
    }
  })
```

- **Nothing runs.** In Settings, run `dg click --role radio --name Local --exact`, then `dg wait --text "Nothing is running."`. There is no `API key` and no `Model` row.
- **No models.** Create an empty `ollama` file and run `dg click --role button --name "Check again"`. The row reads `Ollama is running.` and `Ollama has no model that translates.`
- **Choose a model.** Write `qwen3:4b` and `gpt-oss:120b-cloud` to `ollama` and `google/gemma-4-12b` to `lmstudio`, and check again. The row names both apps and LM Link. The list of the `Model` row has `qwen3:4b` and `google/gemma-4-12b`, and not the cloud model. Type `llama`: no row offers to use it. Choose `qwen3:4b`.
- **Translate.** Set the language, open `walk.pdf` and translate its first line. The popover shows `ollama: Pagina 1: El jardin de las palabras`. The server printed one `POST` to `v1/chat/completions`, with `undefined` for the key and `"reasoning_effort":"none"`.
- **It stops.** Delete both files and press Return in `To`: `Neither Ollama nor LM Studio is running on this computer. Start one, then try again.` Create `lmstudio` again and choose `Try again`: `No app on this computer has the model qwen3:4b now. Choose another one in Settings.`
- **Each provider keeps its own.** Choose `OpenAI`, then `Local`. The model is still `qwen3:4b`, and `<data>/keys.json` did not change.

## Gotchas

- `Copy` replaces the clipboard of the person at this computer. Keep it first (`pbpaste > clip.txt`) and put it back after (`pbcopy < clip.txt`).
- A real provider gets the selected text. Use the fixtures, whose text is CC0.
- Never type a real key with `dg`. It writes every value it fills to `log.jsonl`, and the evidence folder stays on disk.
- Saving with a fixed provider sends the key to that provider. Use a made-up key. The provider refuses it, so nothing is saved and the `Model` row stays hidden.
- To see the real lists of Vercel AI Gateway and OpenRouter, which need no key, cut off only the key check. Save this script and run it with `dg run` after every `launch` or `relaunch`. A made-up key is then saved as not checked, and the button shows `Claude Haiku 5.5` with its price. This reaches into main, so say it in the report.

  ```js
  export default ({ app }) =>
    app.evaluate(() => {
      const real = globalThis.fetch

      globalThis.fetch = (url, init) =>
        /\/(credits|key)$/.test(String(url)) ? Promise.reject(new TypeError()) : real(url, init)
    })
  ```

- After the list closes, wait until it is hidden before you open it again. It fades out, and a click in that time gives it no focus.
- On macOS this build uses a mock Keychain, so it proves neither the real Keychain nor its permission question. Those need a packaged app, with `DOGEAR_USER_DATA` set to a temporary folder.
- Do not click `Get a key`. It opens the browser of the person at this computer.
