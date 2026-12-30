# Markdown editing on an iPhone

Every place Markdown is edited, tapped, typed in and scrolled as on an iPhone, against a model of iOS. **Local only**: no
part of CI, of `npm run suite` or of the GUI suite's time budget. Run it after any change to focus, the keyboard bar,
`platform/holdKeyboard.ts`, `platform/pressOutside.ts`, `platform/keyboardInset.ts`, `FieldEditor` or `MarkdownEditor`.

```
npm run test:ios                                    # every scenario in Chromium and WebKit (about 3 minutes)
npm run test:ios -- --engine webkit --workers 8     # one engine
npm run test:ios -- --grep "scroll" --log           # some, with each one's timeline (focus, keyboard, viewport, scrolls written)
npm run test:ios -- --shard 1/2                      # half of them
npm run test:ios -- --list
npm run test:ios -- --base-url http://localhost:1501   # an app already served (a development-mode build: window.kubus)
```

It builds the app (`gui-tests/.build-ios`), needs Playwright's Chromium and WebKit (it takes the Playwright inside the global
`playwright-cli`; its `install chromium webkit` and `install-deps webkit`), and leaves `gui-tests/report-ios/`:
`results.json` and a screenshot of each failure.

- `model.js` is put into the page before the app starts: what iOS does and desktop engines don't, each rule from WebKit's
  source (named there). The keyboard comes only for a focus within the tap or taken over from a field that has it; the
  visual viewport shrinks late and pans; a tap that makes something clickable appear before its click is a hover and gets
  no click; momentum goes on after the finger, and a script writing `scrollTop` stops it.
- `scenarios.mjs`: what is done, and what must hold: one tap edits, the keyboard comes once and never goes, the caret is
  where the tap was and in sight above the bar, nothing scrolls but the finger.
- `run.mjs`: builds, serves, runs each scenario in a browser profile of its own.

**It is a model, not an iPhone.** Playwright's WebKit is the desktop port: no on-screen keyboard, no iOS text interaction. A
green run says the app keeps to the rules above. When a phone still misbehaves, find the rule that is missing, add it to
`model.js` until a scenario fails as the phone does, and only then change the app.
