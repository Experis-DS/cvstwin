# Style

## Colour

| Token | Value | Use |
|---|---|---|
| Accent | `#CC0000` | The one signal colour: needs someone now, primary action, selected signal |
| Ink | `#1C1C1E` | Text, selected chips |
| Muted / faint | `#62656B` / `#8D9096` | Captions, units |
| Surface / background / plane | `#FFFFFF` / `#FCFCFC` / `#F5F5F6` | Cards, page, wells |
| Rule / strong rule | `#E4E5E8` / `#C9CBD0` | Hairlines, control borders |
| Series blue | `#257DE0` | Every magnitude mark in a chart |
| Blue ramp | `#84B9F3 → #0F4A96` | Ordered steps (funnels, heatmaps, reset states) |
| Context gray | `#B4B7BD` | Comparison series, plan lines, control groups |

Red is never a chart series. It marks state: a filled square is "act now", a hollow square is "watch". Status always ships with a word.

## Type

`'CVS Health Sans', 'Source Sans 3', 'Helvetica Neue', Arial, sans-serif`. Source Sans 3 is bundled as a variable font. Sentence case everywhere. Numbers in tables are tabular; headline numbers are proportional.

## Charts

- One hue for magnitude, gray for context. Text never takes a data colour.
- Thin marks, rounded data ends, hairline solid grid, no dual axes.
- Every chart has a hover readout; every number shown in a chart is also in text nearby.
- A target is a dotted line or a tick, labelled in words.
- Multi-series lines: the selected series is blue, the rest gray, with chips to switch.

## Components

Rounded cards (10 px), pill chips, 8 px buttons. A dotted underline on a number means it opens its chart. A person chip (avatar, name, presence dot) always opens the composer.

## The twin

Hairline line art on near-white. Beacons are red squares; a label pill turns red-bordered when its number is past threshold. Camera frames are rendered from the same geometry and carry detection boxes.

## Copy

Plain verbs, sentence case, no jargon. A button says what happens ("Ask for proof", "Nudge the stores behind"); the toast repeats it in the past tense.
