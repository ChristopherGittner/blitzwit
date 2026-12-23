# Third-party notices

## Audio

No audio files are shipped. All music loops (lobby, question, podium) and sound effects
(join pop, tick, correct, wrong, reveal, whoosh, drumroll, fanfare) are generated at runtime
by `src/web/audio.ts` with the Web Audio API. Melodies, patterns and sounds are original
to Blitzwit and covered by the project's MIT license.

## Art

The logo, favicon, answer shapes (star, bolt, heart, drop, leaf, moon) and backdrop are
original SVG/CSS made for Blitzwit (MIT). So is the treasure island map used by the sample
quizzes (`public/samples/island.svg`). Emoji are rendered by the user's system font.

## Flags

The flags in the language dialog (`src/web/flags/`) are from
[country-flag-icons](https://gitlab.com/catamphetamine/country-flag-icons), MIT license, see
`src/web/flags/LICENSE`.

## Fonts

| Component | License | Source |
| --- | --- | --- |
| Fredoka (via `@fontsource/fredoka`) | SIL Open Font License 1.1 | https://github.com/hafontia-zz/Fredoka |
| Baloo 2 (via `@fontsource/baloo-2`) | SIL Open Font License 1.1 | https://github.com/EkType/Baloo2 |

## Runtime libraries

| Package | License |
| --- | --- |
| express | MIT |
| socket.io / socket.io-client | MIT |
| react / react-dom | MIT |
| qrcode | MIT |
| fflate | MIT |
| @modelcontextprotocol/sdk | MIT |
| zod | MIT |

Run `npx license-checker --production --summary` for the full transitive list.
