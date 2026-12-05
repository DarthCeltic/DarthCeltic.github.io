# Security policy

This repository serves the public MathCase site. It should not receive
credentials, private claims, or personal data. The site does not request a
provider API key; outside-provider use is a separate, explicit consent path.

## Reporting

Use GitHub's private vulnerability reporting for this repository when
available. Otherwise open a minimal issue with a safe reproduction and mark
the title **security**. Do not publish secrets or exploit details. Include the
affected public URL, revision, browser, and a smallest reproducible input.

Site assets are static and the board fails closed when its pinned engine or
receipt cannot be verified. A saved result is not a proof merely because its
hash is present; it must still name and replay its checker.
