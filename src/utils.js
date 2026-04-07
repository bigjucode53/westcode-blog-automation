import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PUBLISHED_PATH = join(__dirname, '..', 'data', 'published.json');

/**
 * Validate required environment variables.
 * LinkedIn vars are optional — pipeline skips LinkedIn if missing.
 */
export function validateEnv() {
  const required = ['ANTHROPIC_API_KEY', 'WP_URL', 'WP_USER', 'WP_APP_PASSWORD'];
  const missing = required.filter((key) => !process.env[key]);

  if (missing.length > 0) {
    throw new Error(`Missing required env vars: ${missing.join(', ')}`);
  }

  const hasLinkedIn = process.env.LINKEDIN_ACCESS_TOKEN && process.env.LINKEDIN_PERSON_ID;
  if (!hasLinkedIn) {
    console.log('⚠️  LinkedIn credentials not set — LinkedIn publish will be skipped.');
  }

  return { hasLinkedIn };
}

/**
 * Check if pipeline is in dry-run mode.
 */
export function isDryRun() {
  return process.env.DRY_RUN === 'true';
}

/**
 * Load the published topics tracker.
 */
export function loadPublished() {
  if (!existsSync(PUBLISHED_PATH)) return [];
  const raw = readFileSync(PUBLISHED_PATH, 'utf-8');
  return JSON.parse(raw);
}

/**
 * Save a new entry to the published topics tracker.
 */
export function savePublished(published, entry) {
  published.push({
    ...entry,
    publishedAt: new Date().toISOString(),
  });
  writeFileSync(PUBLISHED_PATH, JSON.stringify(published, null, 2) + '\n', 'utf-8');
  console.log(`✅ Saved to published.json (${published.length} total entries)`);
}

/**
 * Write a markdown summary to GitHub Actions step summary.
 */
export function writeSummary(data) {
  const summaryPath = process.env.GITHUB_STEP_SUMMARY;

  const md = [
    `## 🚀 Westcode Blog Automation — ${isDryRun() ? 'DRY RUN' : 'Published'}`,
    '',
    `**HN Topic:** [${data.hnTitle}](${data.hnUrl})`,
    `**HN Score:** ${data.hnScore} points`,
    '',
    `**Article:** ${data.wpTitle}`,
    data.wpUrl ? `**URL:** ${data.wpUrl}` : '*Not published (dry-run)*',
    '',
    data.linkedInPublished ? '**LinkedIn:** ✅ Posted' : '**LinkedIn:** ⏭️ Skipped',
    '',
    `**Date:** ${new Date().toISOString()}`,
  ].join('\n');

  console.log('\n--- SUMMARY ---');
  console.log(md);

  if (summaryPath) {
    writeFileSync(summaryPath, md + '\n', { flag: 'a' });
  }
}

/**
 * Jaccard similarity on words — used for dedup.
 */
export function similarity(a, b) {
  const wordsA = new Set(tokenize(a));
  const wordsB = new Set(tokenize(b));

  const intersection = new Set([...wordsA].filter((w) => wordsB.has(w)));
  const union = new Set([...wordsA, ...wordsB]);

  if (union.size === 0) return 0;
  return intersection.size / union.size;
}

function tokenize(text) {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, '')
    .split(/\s+/)
    .filter((w) => w.length > 2);
}
