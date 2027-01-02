# Improving Jovie's chat prompt, one change at a time

One round tries one change to what Jovie's chat is told, and keeps it only if it
beats the version in use. Same cases, rubric and gate as the live A/B
(`ab.sh`); this path reads saved answers, so it needs no metered model call.

1. **Start** when something happened: a failed case, an artist's reject or edit,
   or a new chat model. Never on a clock. One round open at a time.
2. **Change one thing** in the prompt. The same change can't touch the cases,
   rubric, gate, fixtures or limits; `score` refuses it.
3. **Answer** every case three times with each version, same model, order
   shuffled. Name the model. Anything but the live chat model is a stand-in.
4. **Grade blind.** `packets` hides which version wrote what. The reviewer gets
   the packets and never the key.
5. **Decide.** Open cases in `improve` mode, hidden cases in `guard` mode, then
   `verdict`. Keep the change only when it says `keep: true`. A tie keeps the
   old version.
6. **Record** both receipts on the issue, kept or not, with the one lesson.

Hidden cases live outside this public repository. The author of a change never
reads them, and a case the author has seen is retired and replaced.

A version that won on a stand-in still has to win on the live chat model before
it reaches artists.

Stop after three versions in a round, and stop the job after five rounds in a
row with nothing kept: then write up why.
