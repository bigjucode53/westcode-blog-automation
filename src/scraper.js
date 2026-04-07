import { similarity } from './utils.js';

const HN_API = 'https://hacker-news.firebaseio.com/v0';
const TOP_N = 30;
const SIMILARITY_THRESHOLD = 0.4;

const TECH_KEYWORDS = [
  'javascript', 'typescript', 'react', 'vue', 'node', 'deno', 'bun',
  'rust', 'go', 'python', 'web', 'css', 'html', 'api', 'database',
  'ai', 'llm', 'gpt', 'claude', 'machine learning', 'devops', 'docker',
  'kubernetes', 'serverless', 'edge', 'wasm', 'webassembly', 'browser',
  'frontend', 'backend', 'fullstack', 'framework', 'library', 'open source',
  'security', 'performance', 'developer', 'programming', 'software',
  'linux', 'git', 'github', 'deployment', 'cloud', 'aws', 'vercel',
];

/**
 * Fetch top stories from HN, score them, filter dupes, return best match.
 */
export async function selectTopic(publishedTopics) {
  console.log(`📡 Fetching top ${TOP_N} HN stories...`);

  const res = await fetch(`${HN_API}/topstories.json`);
  if (!res.ok) throw new Error(`HN API error: ${res.status}`);

  const allIds = await res.json();
  const topIds = allIds.slice(0, TOP_N);

  // Fetch story details in parallel
  const results = await Promise.allSettled(
    topIds.map((id) =>
      fetch(`${HN_API}/item/${id}.json`).then((r) => {
        if (!r.ok) throw new Error(`Item ${id}: ${r.status}`);
        return r.json();
      })
    )
  );

  const stories = results
    .filter((r) => r.status === 'fulfilled')
    .map((r) => r.value)
    .filter((story) => story && story.type === 'story');

  console.log(`📰 Fetched ${stories.length} stories`);

  // Filter out unwanted stories
  const filtered = stories.filter((s) => {
    if (!s.url) return false;
    if (s.title.startsWith('Ask HN')) return false;
    if (s.title.startsWith('Tell HN')) return false;
    if (s.title.startsWith('Show HN')) return false;
    return true;
  });

  // Filter out already published topics (by ID or title similarity)
  const publishedIds = new Set(publishedTopics.map((p) => p.hnId));
  const publishedTitles = publishedTopics.map((p) => p.hnTitle);

  const deduped = filtered.filter((s) => {
    if (publishedIds.has(s.id)) return false;
    return !publishedTitles.some((pt) => similarity(s.title, pt) > SIMILARITY_THRESHOLD);
  });

  if (deduped.length === 0) {
    throw new Error('No suitable topics found after filtering + dedup');
  }

  // Score stories
  const scored = deduped.map((s) => ({
    ...s,
    totalScore: computeScore(s),
  }));

  // Sort by total score descending
  scored.sort((a, b) => b.totalScore - a.totalScore);

  const best = scored[0];
  const topic = {
    id: best.id,
    title: best.title,
    url: best.url,
    score: best.score,
    descendants: best.descendants || 0,
    hnUrl: `https://news.ycombinator.com/item?id=${best.id}`,
  };

  console.log(`🏆 Selected: "${topic.title}" (score: ${best.totalScore.toFixed(1)})`);
  console.log(`   HN: ${topic.score} pts, ${topic.descendants} comments`);
  console.log(`   URL: ${topic.url}`);

  return topic;
}

function computeScore(story) {
  let total = 0;

  // HN score (normalized, max 5 pts)
  total += Math.min(story.score / 100, 5);

  // Comments engagement (max 3 pts)
  total += Math.min((story.descendants || 0) / 100, 3);

  // Tech keyword matching (2 pts per match, max 10 pts)
  const titleLower = story.title.toLowerCase();
  const keywordMatches = TECH_KEYWORDS.filter((kw) => titleLower.includes(kw));
  total += Math.min(keywordMatches.length * 2, 10);

  // Freshness bonus: stories less than 24h old get up to 3 pts
  if (story.time) {
    const ageHours = (Date.now() / 1000 - story.time) / 3600;
    if (ageHours < 24) {
      total += 3 * (1 - ageHours / 24);
    }
  }

  return total;
}
