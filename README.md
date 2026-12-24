# Ryan J. Gurganious on GitHub Pages

[The portfolio](https://darthceltic.github.io/) introduces the projects and links to their source, demos, and upstream contributions.

- [MathCase](https://darthceltic.github.io/mathcase/) contains the activities, proof reader, workbench, classroom materials, research results, and public evidence. The [plain-question scoreboard](https://darthceltic.github.io/mathcase/scoreboard.html) records the current 30-question provider-free baseline.
- [ARGUS](https://darthceltic.github.io/argus/), [Determinex](https://darthceltic.github.io/determinex/), and [Herculaneum Scroll Tools](https://darthceltic.github.io/herculaneum-scroll-tools/) have project guides with setup or source links.
- [Millennial Mayhem](https://darthceltic.github.io/Millennial-Mayhem/) hosts the playable preview.

## MathCase updates

Edit public MathCase pages and their assets in `mathcase/`, except `mathcase/visitor/`. The board's source is `visitor/` in the [MathCase repository](https://github.com/DarthCeltic/MathCase); change it there.

The publish step, [`scripts/sync_mathcase_site.py`](scripts/sync_mathcase_site.py), copies the files that the source's `visitor/SERVED-ASSETS.json` lists as served, from the public main commit being published. They replace `mathcase/visitor/`, so any other file there is left out. It then sets the engine's source revision, the worker hash and the cache labels, and publishes that tree without committing it.

The committed `mathcase/visitor/` holds a copy of the served board files for local preview and pull request checks, with its own committed engine revision. It can be older than the published board. To refresh it from a public MathCase clone:

    python -B scripts/sync_mathcase_site.py --source-repo PATH_TO_MATHCASE --source-revision FULL_COMMIT --copy-only

[`sync_mathcase_visitor.py`](scripts/sync_mathcase_visitor.py) supplies the Git checks for this step. Do not run it on its own: it copies unfilled cache labels.

Older page URLs redirect to the corresponding MathCase page, including the query and fragment. The root portfolio also forwards bookmarked MathCase case IDs and section anchors. Existing direct evidence and asset URLs remain at their original paths for compatibility. Add new evidence under `mathcase/evidence/`.

For a research result, give readers a question, a small example, the exact claim, and one action they can try. Link to the scoped proof or computation and its receipt. A saved-case reader shows recorded evidence, and the visitor workbench can open the public Lean editor to check a draft.

## Work with MathCase

To suggest a question, reproduce a result, or review a proof, use the public [MathCase collaboration page](https://darthceltic.github.io/mathcase/explore.html#collaborate) and its claimable tasks. For project or hiring questions, use the [portfolio contact page](https://darthceltic.github.io/#contact). Keep a replay command, platform, exit code, and receipt with any report so another person can check the same bytes.

## Local preview and checks

    python -B -m http.server 8000 --bind 127.0.0.1
    python -B tests/public_reading.py
    node --test tests/*.cjs test-*.cjs
    python -B tests/triangle_browser.py --out PATH_TO_NEW_OUTPUT_DIRECTORY

## License

Apache-2.0. See [LICENSE](LICENSE).
