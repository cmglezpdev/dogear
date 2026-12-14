# Translation

A section of Settings where the reader chooses an AI provider and saves its API key. Dogear asks the provider about the key, encrypts it, and from then on shows only its last four characters.

## Sub-features

- `translate-provider` chooses one of five providers, each with its icon.
- `translate-save` checks a key with its provider and saves it. Each provider keeps its own key.
- `translate-refused` saves nothing when the provider refuses the key, and names the provider.
- `translate-unchecked` saves a key that could not be checked, and says so.
- `translate-custom` takes the base URL of any OpenAI-compatible API, and asks for the key again when the URL changes.
- `translate-replace` replaces a saved key, or cancels and keeps it.
- `translate-remove` deletes a key from disk.
- `translate-unreadable` says that the saved keys could not be read, and reads them again.

## How to get to it (user POV)

- In the library, choose the gear icon (`Settings`) and scroll to `Translation`.
- `Get a key` opens the provider's page in the browser. Custom has none.

## Driving it with control-dogear

Preconditions:

- The library is visible, and `<data>/keys.json` does not exist.
- A local server stands in for the provider. Save this as `provider.mjs` in the scratchpad and run it in the background with `node provider.mjs 48114`. It accepts one key, never answers `sk-hang-0000`, and refuses the rest.

```js
import { createServer } from 'node:http'

createServer((request, response) => {
  const key = request.headers.authorization

  console.log(request.method, request.url, key)

  if (key === 'Bearer sk-hang-0000') return

  response.writeHead(key === 'Bearer sk-good-key-4f9c' ? 200 : 401).end('{}')
}).listen(Number(process.argv[2]), '127.0.0.1')
```

- **Open.** Run `dg click --role button --name Settings --exact`, `dg wait --role radio --name "Vercel AI Gateway"`, then `dg snapshot --path translate/00-no-key.aria.yml`. The radio group `Provider` has `Vercel AI Gateway` (checked), `OpenRouter`, `OpenAI`, `Anthropic` and `Custom`. Below it are the textbox `API key`, the link `Get a key` and the button `Save`.
- **Refused by a real provider.** Run `dg click --role radio --name OpenAI`, `dg fill --css '#provider-key' --value sk-not-a-real-key-0000`, `dg click --role button --name Save --exact`, then `dg wait --role alert --contains "OpenAI refused this key. Check it and try again." --timeout 15000`. `<data>/keys.json` still does not exist. When the section says `The key is saved, but it could not be checked.` instead, OpenAI did not answer: run `dg click --role button --name Remove --exact`, report the step as not verified, and go on. The other three fixed providers answer the same way with their own name.
- **Custom.** Run `dg click --role radio --name Custom`, `dg fill --css '#provider-url' --value http://127.0.0.1:48114/v1/`, `dg fill --css '#provider-key' --value sk-good-key-4f9c`, `dg click --role button --name Save --exact`, then `dg wait --text "Key that ends in 4f9c"`. The section shows `•••• 4f9c`, `Replace` and `Remove`, and the URL has no trailing slash. The server printed one `GET /v1/models`. Run `dg screenshot --css 'section[aria-label=Translation]' --path translate/01-saved.png`.
- **It is encrypted.** `ls -l <data>/keys.json` shows `-rw-------`. The file holds `sealed`, `lastFour` and `baseUrl`, and `grep -r sk-good-key <data>` finds nothing. `dg db "SELECT value FROM settings"` holds `"translation":{"provider":"custom"}` and no key.
- **It persists.** Run `dg relaunch`, open Settings again, then `dg wait --text "Key that ends in 4f9c"`.
- **Replace, refused and not checked.** Run `dg click --role button --name Replace`, fill `#provider-key` with `sk-wrong-0000` and press Enter with `dg press --key Enter`. The alert names `127.0.0.1:48114`, and `dg click --role button --name Cancel` brings `•••• 4f9c` back. Choose `Replace` again and save `sk-hang-0000`: the button reads `Checking…`, and after 10 s `dg wait --text "The key is saved, but it could not be checked." --timeout 15000` passes.
- **Change the URL.** Run `dg fill --css '#provider-url' --value https://example.com/v1`. The saved key gives way to an empty `API key` field and `Paste the key for the new URL. The saved key works only with the old one.` `dg click --role button --name Cancel` brings back the old URL and the key. The server received nothing.
- **Remove.** Run `dg click --role button --name Remove --exact`. The `API key` field is empty again and `<data>/keys.json` is `{}`.
- **Keys that cannot be read.** Run `rm <data>/keys.json && mkdir <data>/keys.json`, then `dg relaunch`. A toast says `Dogear cannot read its saved keys.` In Settings the `API key` row says `Dogear could not read the saved keys.` Run `rmdir <data>/keys.json` and `dg click --role button --name "Try again"`. The empty `API key` field is back.
- **Light and dark.** Follow the `dg run` step in the Gotchas of [Appearance](./appearance.md) and take a screenshot of the section in each app theme. All five icons are clear.
- **No errors.** Run `dg errors`, then stop the server.

## Gotchas

- Never type a real key with `dg`. It writes every value it fills to `log.jsonl`, and the evidence folder stays on disk.
- Saving with a fixed provider sends the key to that provider. Use a made-up key.
- This build uses a mock Keychain, so it proves neither the real Keychain nor its permission question. Those need a packaged app, with `DOGEAR_USER_DATA` set to a temporary folder.
- Do not click `Get a key`. It opens the browser of the person at this computer.
