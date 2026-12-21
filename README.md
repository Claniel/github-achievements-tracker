# GitHub Achievements Tracker

**See your real progress toward every GitHub achievement tier, and find out why a badge did not show up.**

[![CI](https://github.com/Claniel/github-achievements-tracker/actions/workflows/ci.yml/badge.svg)](https://github.com/Claniel/github-achievements-tracker/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/Claniel/github-achievements-tracker)](https://github.com/Claniel/github-achievements-tracker/releases)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Web page](https://img.shields.io/badge/try%20it-in%20the%20browser-22305a)](https://claniel.github.io/github-achievements-tracker/)

The well known GitHub achievements lists tell you what each badge is. This tool tells you where **you** stand: how many merged pull requests until the next Pull Shark tier, whether your Pair Extraordinaire pull request really qualifies, and which condition failed when a badge does not appear.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/demo/achievements-dark.svg">
  <img alt="Card made by the GitHub Action: every achievement with tier dots, a progress bar and the next goal" src="docs/demo/achievements-light.svg" width="100%">
</picture>

It comes in three parts that share the same code:

| | What it does | Where |
| --- | --- | --- |
| **GitHub Action** | Puts a progress card (dark and light) and a table in your profile README, updated every day. | [Set it up](#github-action-for-your-profile-readme) |
| **Web page** | Progress for any username, plus the **Why didn't I get it?** checker for a pull request, issue, commit or discussion. | [claniel.github.io/github-achievements-tracker](https://claniel.github.io/github-achievements-tracker/) |
| **Command line** | The same report and checker in your terminal. One file, no dependencies. | [Use it](#command-line-tool) |

## GitHub Action for your profile README

1. In the README of your profile repository (the repository named like your username), add the two markers where the card should go:

   ```markdown
   <!-- ACHIEVEMENTS:START -->
   <!-- ACHIEVEMENTS:END -->
   ```

2. Add `.github/workflows/achievements.yml`:

   ```yaml
   name: Achievements
   on:
     schedule:
       - cron: "17 6 * * *"
     workflow_dispatch:
   permissions:
     contents: write
   jobs:
     update:
       runs-on: ubuntu-latest
       steps:
         - uses: actions/checkout@v7
         - uses: Claniel/github-achievements-tracker@v1
   ```

3. Run it once from the Actions tab. From then on it updates every morning and **commits only when something changed**.

The Action reads your public achievements page (the only place that shows the tiers GitHub really awarded) and the public API with the workflow's own `GITHUB_TOKEN`. No personal token is needed. It writes:

* `achievements/achievements-dark.svg` and `achievements/achievements-light.svg`, shown with a `<picture>` tag so the card follows the reader's theme;
* a Markdown progress table between the markers;
* `achievements/achievements.json` with the counts, so a day when GitHub does not answer keeps the last known values instead of wiping your progress.

See [docs/demo/README.md](docs/demo/README.md) for real output.

### Inputs

| Input | Default | What it does |
| --- | --- | --- |
| `username` | the repository owner | Account to track. |
| `token` | `github.token` | Token for the API. The workflow token is enough; it only reads public data. |
| `readme` | `README.md` | File to update between the markers. If the markers are missing, the section is added at the end. |
| `output-dir` | `achievements` | Folder for the cards and the state file. |
| `card` | `true` | Write the SVG cards and show them. |
| `table` | `true` | Show the Markdown table. |
| `commit` | `true` | Commit and push when something changed. Set to `false` to only write the files. |
| `commit-message` | `Update GitHub achievements progress` | Commit message. |
| `committer-name`, `committer-email` | `github-actions[bot]` | Who the commit is from. |

### Outputs

`changed` (`true` or `false`), `tiers` (tiers shown on the profile), `total-tiers` (19 today) and `json` (path of the state file).

## Web page

Type any username at [claniel.github.io/github-achievements-tracker](https://claniel.github.io/github-achievements-tracker/) to see progress toward every tier, with links to the pull requests and repositories behind the numbers. It runs fully in your browser against the public GitHub API.

![The web page showing progress toward every GitHub achievement tier](docs/screenshot-progress-light.png)

## Why didn't I get it? Checker

Paste a link on the [web page](https://claniel.github.io/github-achievements-tracker/#checker) or run `check` in the terminal. It goes through each condition and marks the one that fails.

![The checker explaining that a pull request does not count for Pair Extraordinaire](docs/screenshot-checker.png)

| Badge | What it checks |
| --- | --- |
| **Pair Extraordinaire** | Merged; merged into the default branch; public repository (and not a fork); a `Co-authored-by:` line GitHub actually reads, with the exact problem when it does not (misspelled key, missing `<email>`, a list dash in front); the email belongs to the person (noreply ID matches the account, or the public email; with a token it asks GitHub which account it links); the merge method kept the trailer (catches squash merges that dropped it); the badge goes to the co-author, not someone who listed themself; recent merges get a note about GitHub's delays. |
| **YOLO** | Merged, no review before the merge, who pressed merge, and whether a review was requested. |
| **Quickdraw** | Closed within 5 minutes of opening, and by whom. Works for issues and pull requests. |
| **Pull Shark** | Merged, and opened by the person. |
| **Galaxy Brain** | The category accepts answers, an answer was marked, who wrote it, and whether it is in GitHub's Community forum after the February 2024 change. Needs a token, because GitHub only offers Discussions through GraphQL. |

Links are shareable: `https://claniel.github.io/github-achievements-tracker/?check=<link>&as=<username>`.

### Honest limits of the web page

* Browsers cannot read github.com pages from another site (CORS), so the page **cannot see your profile's real tiers**. It estimates them from public counts and says so. The Action and the CLI read the real tiers.
* Without a token GitHub allows about 60 API requests an hour and 10 searches a minute per visitor. An optional fine-grained token raises that. It stays in your browser (saved only if you tick Remember) and the page's Content Security Policy only allows requests to `api.github.com`.
* Only public data is counted. Private contributions can count on GitHub if you show them on your profile, and this tool cannot see them.

## Command line tool

Needs Node.js 18 or newer. Nothing to install:

```sh
npx github:Claniel/github-achievements-tracker octocat
npx github:Claniel/github-achievements-tracker check https://github.com/owner/repo/pull/123 --user octocat
```

Or download [cli.mjs](cli.mjs) with the `src` folder and run `node cli.mjs octocat`. Set `GITHUB_TOKEN` (or `GH_TOKEN`) for higher limits and Galaxy Brain counts, and add `--json` for machine readable output. `check` exits with code 2 when the main badge for the link does not count (Pair Extraordinaire for pull requests and commits, Quickdraw for issues, Galaxy Brain for discussions), so it works in scripts.

```text
GitHub achievements of @Claniel  5 of 19 tiers

  Pull Shark           x2 Bronze   █████░░░░░░░░░░░░░░░  46 / 128      82 more merged pull requests to x3 Silver
  Starstruck           Not yet     ███░░░░░░░░░░░░░░░░░  2 / 16        14 more stars on one repository to unlock
  Pair Extraordinaire  Not yet     ████████████████████  1 / 1         Reached. Waiting for GitHub to show it
  Galaxy Brain         Not yet     ██████████░░░░░░░░░░  1 / 2         1 more accepted answer to unlock
  Quickdraw            Earned      ████████████████████  1 / 1         Done
  YOLO                 Earned      ████████████████████  1 / 1         Done
  Public Sponsor       Earned      ████████████████████  1 / 1         Done
```

## All GitHub achievements and their tiers

GitHub does not publish the thresholds. These match the long running community lists ([Schweinepriester/github-profile-achievements](https://github.com/Schweinepriester/github-profile-achievements) and [drknzz/GitHub-Achievements](https://github.com/drknzz/GitHub-Achievements)) and what people see on real profiles.

| Achievement | How you earn it | Default | x2 Bronze | x3 Silver | x4 Gold |
| --- | --- | --- | --- | --- | --- |
| Pull Shark | Merged pull requests that you opened | 2 | 16 | 128 | 1024 |
| Starstruck | Stars on one repository you created | 16 | 128 | 512 | 4096 |
| Pair Extraordinaire | Merged pull requests where you are a co-author | 1 | 10 | 24 | 48 |
| Galaxy Brain | Discussion answers marked as accepted | 2 | 8 | 16 | 32 |
| Quickdraw | Close an issue or pull request within 5 minutes of opening it | once | | | |
| YOLO | Merge a pull request without a review | once | | | |
| Public Sponsor | Sponsor someone in public through [GitHub Sponsors](https://github.com/sponsors) | once | | | |

Badges the tool shows when you have them but cannot measure: **Finishing Touch** (for pull requests that improved GitHub's own interface), **Arctic Code Vault Contributor** and **Mars 2020 Contributor** (retired), **Heart On Your Sleeve** and **Open Sourcerer** (not available right now).

## FAQ

### Why is Pair Extraordinaire not showing?

All of these have to be true for the pull request:

* It is **merged into the default branch**. Merges into other branches do not count ([GitHub's rules for contributions](https://docs.github.com/en/account-and-profile/how-tos/contribution-settings/troubleshooting-missing-contributions)).
* The repository is **public**, or you [show private contributions](https://docs.github.com/en/account-and-profile/how-tos/contribution-settings/manage-visibility-settings-for-private-contributions-and-achievements).
* The commit that lands has a line `Co-authored-by: Name <email>` spelled exactly like that (letter case does not matter). Put it at the end, after a blank line, as in [GitHub's guide](https://docs.github.com/en/pull-requests/how-tos/commit-changes/creating-a-commit-with-multiple-authors).
* The email belongs to the co-author's account. The safest one is their noreply address, `ID+username@users.noreply.github.com` ([where to find it](https://docs.github.com/en/account-and-profile/reference/email-addresses-reference)). A wrong ID is a common reason it fails.
* The co-author is a different person from the commit author.

The [checker](https://claniel.github.io/github-achievements-tracker/#checker) tells you which one failed. What we found by testing real commits with GitHub's API: GitHub links a correct `Co-authored-by` line even when it is not in the last paragraph, but it ignores look-alikes such as `Coauthored-by:` or `Co-authored by:`.

### Who gets Pair Extraordinaire, the author or the co-author?

The credit goes to the people named in the `Co-authored-by` trailer. Reports differ on whether the main author is counted too, so when two people really work together, take turns: each opens some of the pull requests and names the other as co-author.

### Does squash and merge keep co-authors?

Usually. When you squash, GitHub fills the message box with the commit messages and their `Co-authored-by` lines. If the person merging deletes those lines, the final commit has no co-author and the pull request does not count. Merge commits and rebase merges keep the original commits. See [about merge methods](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/configuring-pull-request-merges/about-merge-methods-on-github). The checker shows the merge method and whether the trailer survived.

### Why don't my GitHub Community answers count for Galaxy Brain?

On February 6, 2024 GitHub [turned off achievements in its Community forum](https://github.com/orgs/community/discussions/106536) because people flooded it with low quality posts to farm badges. Answers marked there before that day still count. Accepted answers in any other repository's Discussions still count. The tracker leaves newer Community answers out of your count and tells you how many there were.

### My achievement is delayed. How long does it take?

Often minutes, but GitHub has an [open incident about achievements showing up late](https://github.com/orgs/community/discussions/203416), in some cases by several days, and about profiles that look different signed in and signed out. If the checker passes everything, waiting is the fix. Someone in that thread who asked Support was told badges cannot be reissued by hand. The Action marks tiers you reached but GitHub does not show yet as **Waiting for GitHub**.

### Do private contributions count?

They can. Turn on **Private contributions** in your contribution settings and keep **Show Achievements on my profile** on ([GitHub's guide](https://docs.github.com/en/account-and-profile/how-tos/contribution-settings/manage-visibility-settings-for-private-contributions-and-achievements)). This tool only counts public data, so when your profile shows a higher tier than the public numbers explain, private work is the usual reason. The Action notes that.

### Does Pull Shark count closed or reviewed pull requests?

No. Pull Shark counts **merged pull requests that you opened**. Closed ones, reviews, and merging other people's pull requests do not count. Merging your own pull requests in your own repositories does count.

### How do YOLO and Quickdraw work?

**YOLO** goes to the person who merges a pull request that had no review. The first reports said a reviewer had to be requested; since mid 2022 people get it without that. **Quickdraw** is for closing an issue or pull request within 5 minutes of opening it.

### Why does the web page say "estimated"?

Your real tiers are only on your profile page, and browsers block one site from reading another site's pages. The web page counts from the public API instead. The Action and the CLI read the profile page and show the real tiers.

## How the numbers are counted

* **Pull Shark**: search for your merged public pull requests (`type:pr author:you is:merged is:public`).
* **Starstruck**: the most starred repository you own that is not a fork.
* **Pair Extraordinaire**: commits on default branches whose `Co-authored-by` line names you (your noreply address, your public email, or your name), each matched to its merged pull request. Copies in forks, your own commits and direct pushes are left out. Lines GitHub cannot link are reported separately.
* **Galaxy Brain** (token needed): your accepted answers from GraphQL, without Community answers marked after February 6, 2024, compared with a discussion search; the larger number wins because each source misses some old answers.
* **Quickdraw, YOLO, Public Sponsor**: the Action reads them from your profile. The web page looks for evidence (an item closed within 5 minutes, a pull request you merged without review, a public sponsorship) and says "likely" when it finds one.

## Play fair

This tool exists to explain the rules for real work. Farming badges with fake pull requests, sock puppet accounts, scripted activity or bought and swapped stars breaks GitHub's [Acceptable Use Policies](https://docs.github.com/en/site-policy/acceptable-use-policies/github-acceptable-use-policies) (spam, inauthentic activity, rank abuse). GitHub has said it removes such content and can suspend accounts for it. Badges are fun because they are earned: fix a bug in a project you use, answer a question you know, pair with a friend on something real.

## Privacy and security

* No server, no analytics, no cookies. The web page talks only to `api.github.com`.
* Tokens are never logged. In the Action the token is masked; in the browser it is kept only in your browser.
* The Action only writes inside your repository and refuses paths outside it.

See [SECURITY.md](SECURITY.md) to report a problem.

## Contributing

Issues and pull requests are welcome, especially reports where the tracker and your profile disagree. That is how the rules get more precise. See [CONTRIBUTING.md](CONTRIBUTING.md). Tests run with `npm test` (no install needed) and `npx playwright test` for the web page.

## License

[MIT](LICENSE). The page font is [Bricolage Grotesque](https://github.com/ateliertriay/bricolage) under the [SIL Open Font License](site/fonts/OFL.txt). Not affiliated with GitHub.
