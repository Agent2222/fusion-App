# Always end with a plain-English summary

Project rule (canonical source: `.cursor/rules/communication-style.mdc`).

Every task completion message must have two parts, in this order:

1. **Technical summary** — what changed, which files, how it was verified.
2. **In plain terms** — the same outcome explained to a non-engineer.

Rules for the plain-English part:

- Heading: `## In plain terms` (or `## Plain English`).
- 3–10 short sentences/bullets. No file paths, function names, test output or jargon.
- Describe what the user can now **do** or **see** in the product, not how it was coded.
- Say what stayed the same / is safe, and name anything they must still check by hand.
- Surface limits and risks plainly here too.
- If the user must act (deploy, click through a screen, enter dates), give plain numbered steps.
- Never drop the technical summary — both are required. For a one-line fix, one plain sentence is enough.
