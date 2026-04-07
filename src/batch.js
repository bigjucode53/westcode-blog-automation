/**
 * Batch script — generate 10 articles with backdated publication dates.
 * Usage: node src/batch.js
 */

import { loadPublished, savePublished, similarity } from './utils.js';
import { generateContent } from './generator.js';
import { publishToWordPress } from './wordpress.js';
import { fetchFeaturedImage } from './image.js';

const HN_API = 'https://hacker-news.firebaseio.com/v0';
const TOTAL_ARTICLES = 10;

const TECH_KEYWORDS = [
  'javascript', 'typescript', 'react', 'vue', 'node', 'rust', 'go', 'python',
  'web', 'css', 'api', 'database', 'ai', 'llm', 'docker', 'kubernetes',
  'frontend', 'backend', 'framework', 'open source', 'security', 'performance',
  'developer', 'programming', 'software', 'linux', 'git', 'cloud', 'wasm',
];

async function main() {
  console.log(`🚀 Batch: generating ${TOTAL_ARTICLES} articles\n`);

  const published = loadPublished();

  // Fetch top 200 best stories for variety
  console.log('📡 Fetching HN best stories...');
  const res = await fetch(`${HN_API}/beststories.json`);
  const allIds = await res.json();

  // Fetch details for top 100
  const results = await Promise.allSettled(
    allIds.slice(0, 100).map((id) =>
      fetch(`${HN_API}/item/${id}.json`).then((r) => r.json())
    )
  );

  const stories = results
    .filter((r) => r.status === 'fulfilled' && r.value)
    .map((r) => r.value)
    .filter((s) => {
      if (!s.url || s.type !== 'story') return false;
      if (s.title.startsWith('Ask HN') || s.title.startsWith('Tell HN') || s.title.startsWith('Show HN')) return false;
      // Must have some tech relevance
      const titleLower = s.title.toLowerCase();
      return TECH_KEYWORDS.some((kw) => titleLower.includes(kw));
    });

  console.log(`📰 ${stories.length} tech stories available\n`);

  // Filter out already published + deduplicate among themselves
  const publishedTitles = published.map((p) => p.hnTitle);
  const selected = [];

  for (const story of stories) {
    if (selected.length >= TOTAL_ARTICLES) break;

    const isDupe = publishedTitles.some((pt) => similarity(story.title, pt) > 0.4);
    const isDupeInBatch = selected.some((s) => similarity(story.title, s.title) > 0.4);
    if (isDupe || isDupeInBatch) continue;

    selected.push(story);
  }

  console.log(`✅ Selected ${selected.length} topics:\n`);
  selected.forEach((s, i) => console.log(`   ${i + 1}. ${s.title} (${s.score} pts)`));
  console.log('');

  // Generate dates: one per Monday going back N weeks
  const now = new Date();
  const dates = [];
  for (let i = TOTAL_ARTICLES; i >= 1; i--) {
    const d = new Date(now);
    d.setDate(d.getDate() - i * 7);
    // Set to Monday 9:00 UTC
    const day = d.getDay();
    const diff = day === 0 ? -6 : 1 - day;
    d.setDate(d.getDate() + diff);
    d.setHours(9, 0, 0, 0);
    dates.push(d);
  }

  // Generate and publish each article
  for (let i = 0; i < selected.length; i++) {
    const story = selected[i];
    const pubDate = dates[i];

    console.log(`\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━`);
    console.log(`📝 Article ${i + 1}/${selected.length}: ${story.title}`);
    console.log(`📅 Date: ${pubDate.toISOString().split('T')[0]}`);
    console.log(`━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━`);

    const topic = {
      id: story.id,
      title: story.title,
      url: story.url,
      score: story.score,
      descendants: story.descendants || 0,
      hnUrl: `https://news.ycombinator.com/item?id=${story.id}`,
    };

    try {
      // Generate content
      const { article, linkedinPost } = await generateContent(topic);

      // Fetch featured image
      const featuredMediaId = await fetchFeaturedImage(article);

      // Publish with backdated date
      const wpUrl = await publishToWordPressWithDate(article, featuredMediaId, pubDate);

      // Save to tracker
      savePublished(published, {
        hnId: topic.id,
        hnTitle: topic.title,
        hnUrl: topic.hnUrl,
        wpTitle: article.title,
        wpUrl,
        linkedInPublished: false,
      });

      console.log(`✅ Done: ${wpUrl}\n`);

      // Wait 65s to respect Groq free tier (12k tokens/min)
      if (i < selected.length - 1) {
        console.log('⏳ Waiting 65s (Groq rate limit)...');
        await new Promise((r) => setTimeout(r, 65000));
      }
    } catch (err) {
      console.error(`❌ Failed article ${i + 1}: ${err.message}`);
      console.error(err.stack);
      // Continue with next article
    }
  }

  console.log(`\n🎉 Batch complete! ${selected.length} articles generated.`);
}

/**
 * Publish to WordPress with a specific date.
 */
async function publishToWordPressWithDate(article, featuredMediaId, date) {
  const credentials = `${process.env.WP_USER}:${process.env.WP_APP_PASSWORD}`;
  const encoded = Buffer.from(credentials).toString('base64');
  const wpApiBase = `${process.env.WP_URL}/wp-json/wp/v2`;

  // Resolve category
  let categoryId = null;
  const categorySlug = (article.category || 'tech').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const catRes = await fetch(`${wpApiBase}/categories?slug=${categorySlug}`, {
    headers: { Authorization: `Basic ${encoded}` },
  });
  if (catRes.ok) {
    const cats = await catRes.json();
    if (cats.length > 0) categoryId = cats[0].id;
    else {
      const createRes = await fetch(`${wpApiBase}/categories`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Basic ${encoded}` },
        body: JSON.stringify({ name: article.category, slug: categorySlug }),
      });
      if (createRes.ok) categoryId = (await createRes.json()).id;
    }
  }

  // Resolve tags
  const tagIds = [];
  for (const tagName of (article.tags || [])) {
    const slug = tagName.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, '-');
    const tagRes = await fetch(`${wpApiBase}/tags?slug=${slug}`, {
      headers: { Authorization: `Basic ${encoded}` },
    });
    if (tagRes.ok) {
      const existing = await tagRes.json();
      if (existing.length > 0) { tagIds.push(existing[0].id); continue; }
    }
    const createRes = await fetch(`${wpApiBase}/tags`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Basic ${encoded}` },
      body: JSON.stringify({ name: tagName, slug }),
    });
    if (createRes.ok) tagIds.push((await createRes.json()).id);
  }

  const res = await fetch(`${wpApiBase}/posts`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Basic ${encoded}`,
    },
    body: JSON.stringify({
      title: article.title,
      slug: article.slug,
      content: article.content,
      excerpt: article.excerpt,
      status: 'publish',
      date: date.toISOString(),
      categories: categoryId ? [categoryId] : [],
      tags: tagIds,
      featured_media: featuredMediaId || 0,
    }),
  });

  if (!res.ok) {
    const error = await res.text();
    throw new Error(`WordPress API error ${res.status}: ${error}`);
  }

  const post = await res.json();
  return post.link;
}

main().catch((err) => {
  console.error('\n💥 Batch failed:', err.message);
  process.exit(1);
});
