# Security

## Reporting a problem

Please report security problems privately through [GitHub's private vulnerability reporting](https://github.com/Claniel/github-achievements-tracker/security/advisories/new) instead of a public issue. You will get an answer within a few days.

## What the tool does with tokens

* **Action**: uses the token you pass (by default the workflow's own `GITHUB_TOKEN`) only for requests to `api.github.com`. It is masked in logs and never written to files.
* **Web page**: the optional token stays in your browser. It is saved in local storage only if you tick "Remember on this device", and the page's Content Security Policy allows network requests only to `api.github.com`. There is no server and no analytics.
* **CLI**: reads `GITHUB_TOKEN` or `GH_TOKEN` from the environment and sends it only to `api.github.com`.

A fine-grained token with read access to public repositories and no other permissions is enough for everything this tool does.
