# Jovie skill

This skill is the one `@jovie/cli` prints with `jovie skill`.
It uses Jovie’s public CLI and requires Node.js 24.22.3 or later.

Install it with Hermes:

```sh
hermes skills install JovieInc/Jovie/skills/jovie
```

This directory is licensed under [Apache-2.0](LICENSE), as is `@jovie/cli`.
The repository root license applies to the rest of the repository.

The same skill ships in the Claude plugin (`/plugin marketplace add JovieInc/Jovie`).

To regenerate after editing the skill, build the CLI and run:

```sh
node packages/jovie-cli/dist/cli.js skill > skills/jovie/SKILL.md
```

A test in `packages/jovie-cli` fails while this copy, the Claude plugin's copy
and `jovie skill` differ.

Edit `packages/jovie-cli/src/skill.ts`, never this file directly.
Keep `LICENSE` identical to the published package’s license.
