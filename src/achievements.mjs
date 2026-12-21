// The catalog of GitHub profile achievements this tool tracks, with the tier thresholds.
// Thresholds are not published by GitHub. They match the long running community lists
// (Schweinepriester/github-profile-achievements and drknzz/GitHub-Achievements), which agree
// with each other and with what people report on their own profiles.

export const TIER_NAMES = ['Default', 'Bronze', 'Silver', 'Gold'];

// Tier label colors GitHub uses on profiles (x2, x3, x4).
export const TIER_COLORS = ['#3fb950', '#F9BFA7', '#E1E4E4', '#FAE57E'];

// Answers chosen in GitHub's own Community forum stopped counting for Galaxy Brain on this day.
// https://github.com/orgs/community/discussions/106536
export const COMMUNITY_REPO = 'community/community';
export const COMMUNITY_CUTOFF = '2024-02-06T19:22:59Z';

export const QUICKDRAW_SECONDS = 5 * 60;

export const DOCS = {
  coAuthors: 'https://docs.github.com/en/pull-requests/how-tos/commit-changes/creating-a-commit-with-multiple-authors',
  emails: 'https://docs.github.com/en/account-and-profile/reference/email-addresses-reference',
  privateContributions: 'https://docs.github.com/en/account-and-profile/how-tos/contribution-settings/manage-visibility-settings-for-private-contributions-and-achievements',
  missingContributions: 'https://docs.github.com/en/account-and-profile/how-tos/contribution-settings/troubleshooting-missing-contributions',
  mergeMethods: 'https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/configuring-pull-request-merges/about-merge-methods-on-github',
  communityChange: 'https://github.com/orgs/community/discussions/106536',
  delays: 'https://github.com/orgs/community/discussions/203416',
  acceptableUse: 'https://docs.github.com/en/site-policy/acceptable-use-policies/github-acceptable-use-policies',
  sponsors: 'https://github.com/sponsors',
  blog: 'https://github.blog/news-insights/product-news/introducing-achievements-recognizing-the-many-stages-of-a-developers-coding-journey/',
};

// The achievements anyone can still earn. `metric` names the count in collected stats.
export const ACHIEVEMENTS = [
  {
    slug: 'pull-shark',
    name: 'Pull Shark',
    tiers: [2, 16, 128, 1024],
    metric: 'pullShark',
    unit: 'merged pull requests',
    one: 'merged pull request',
    how: 'Pull requests you opened that got merged',
  },
  {
    slug: 'starstruck',
    name: 'Starstruck',
    tiers: [16, 128, 512, 4096],
    metric: 'starstruck',
    unit: 'stars on one repository',
    one: 'star on one repository',
    how: 'Stars on a repository you created',
  },
  {
    slug: 'pair-extraordinaire',
    name: 'Pair Extraordinaire',
    tiers: [1, 10, 24, 48],
    metric: 'pair',
    unit: 'co-authored pull requests',
    one: 'co-authored pull request',
    how: 'Merged pull requests where you are a co-author',
  },
  {
    slug: 'galaxy-brain',
    name: 'Galaxy Brain',
    tiers: [2, 8, 16, 32],
    metric: 'galaxyBrain',
    unit: 'accepted answers',
    one: 'accepted answer',
    how: 'Discussion answers that were marked as the answer',
  },
  {
    slug: 'quickdraw',
    name: 'Quickdraw',
    tiers: [1],
    metric: 'quickdraw',
    how: 'Closed an issue or pull request within 5 minutes of opening it',
    todo: 'Close an issue or pull request within 5 minutes of opening it',
  },
  {
    slug: 'yolo',
    name: 'YOLO',
    tiers: [1],
    metric: 'yolo',
    how: 'Merged a pull request without a review',
    todo: 'Merge a pull request that had no review',
  },
  {
    slug: 'public-sponsor',
    name: 'Public Sponsor',
    tiers: [1],
    metric: 'publicSponsor',
    how: 'Sponsored someone in public with GitHub Sponsors',
    todo: 'Sponsor someone in public with GitHub Sponsors',
  },
];

// Achievements that can show up on a profile but that this tool cannot measure.
export const OTHER_ACHIEVEMENTS = {
  'finishing-touch': { name: 'Finishing Touch', kind: 'special', why: 'For merged pull requests that improved the quality of GitHub\'s own interface.' },
  'arctic-code-vault-contributor': { name: 'Arctic Code Vault Contributor', kind: 'retired', why: 'Retired. For code in the 2020 GitHub Archive Program.' },
  'mars-2020-contributor': { name: 'Mars 2020 Contributor', kind: 'retired', why: 'Retired. For code used in the Mars 2020 helicopter mission.' },
  'heart-on-your-sleeve': { name: 'Heart On Your Sleeve', kind: 'disabled', why: 'Not available right now.' },
  'open-sourcerer': { name: 'Open Sourcerer', kind: 'disabled', why: 'Not available right now.' },
};

export const TOTAL_TIERS = ACHIEVEMENTS.reduce((n, a) => n + a.tiers.length, 0);

export function achievement(slug) {
  return ACHIEVEMENTS.find((a) => a.slug === slug);
}

export function prettyName(slug) {
  const known = achievement(slug) || OTHER_ACHIEVEMENTS[slug];
  if (known) return known.name;
  return slug.split('-').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
}
