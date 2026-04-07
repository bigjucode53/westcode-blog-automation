import { validateEnv, isDryRun, loadPublished, savePublished, writeSummary } from './utils.js';
import { selectTopic } from './scraper.js';
import { generateContent } from './generator.js';
import { publishToWordPress } from './wordpress.js';
import { publishToLinkedIn } from './linkedin.js';
import { fetchFeaturedImage } from './image.js';

async function main() {
  console.log('🚀 Westcode Blog Automation Pipeline');
  console.log(`   Mode: ${isDryRun() ? '🧪 DRY RUN' : '🔴 PRODUCTION'}`);
  console.log('');

  // 1. Validate environment
  const { hasLinkedIn } = validateEnv();

  // 2. Load published history
  const published = loadPublished();
  console.log(`📚 ${published.length} previously published topics`);

  // 3. Select topic from Hacker News
  const topic = await selectTopic(published);

  // 4. Generate content with Claude
  const { article, linkedinPost } = await generateContent(topic);

  // 5. Fetch featured image from Unsplash
  let featuredMediaId = null;
  if (!isDryRun()) {
    featuredMediaId = await fetchFeaturedImage(article);
  }

  // 6. Publish to WordPress
  let wpUrl = null;
  if (!isDryRun()) {
    wpUrl = await publishToWordPress(article, featuredMediaId);
  } else {
    console.log('\n🧪 DRY RUN: WordPress publish skipped');
    console.log(`   Would publish: "${article.title}"`);
  }

  // 7. Publish to LinkedIn
  let linkedInPublished = false;
  if (!isDryRun() && hasLinkedIn && wpUrl) {
    linkedInPublished = await publishToLinkedIn(linkedinPost, wpUrl);
  } else if (isDryRun()) {
    console.log('🧪 DRY RUN: LinkedIn publish skipped');
    console.log(`   Post preview:\n${linkedinPost.text.slice(0, 200)}...`);
  }

  // 8. Save to published tracker
  if (!isDryRun()) {
    savePublished(published, {
      hnId: topic.id,
      hnTitle: topic.title,
      hnUrl: topic.hnUrl,
      wpTitle: article.title,
      wpUrl,
      linkedInPublished,
    });
  }

  // 9. Write summary
  writeSummary({
    hnTitle: topic.title,
    hnUrl: topic.hnUrl,
    hnScore: topic.score,
    wpTitle: article.title,
    wpUrl,
    linkedInPublished,
  });

  console.log('\n🎉 Pipeline complete!');
}

main().catch(async (err) => {
  console.error('\n💥 Pipeline failed:', err.message);
  console.error(err.stack);

  // Write failure to GitHub Actions summary
  const summaryPath = process.env.GITHUB_STEP_SUMMARY;
  if (summaryPath) {
    const { writeFileSync } = await import('node:fs');
    writeFileSync(
      summaryPath,
      `## ❌ Pipeline Failed\n\n\`\`\`\n${err.message}\n\`\`\`\n`,
      { flag: 'a' }
    );
  }

  process.exit(1);
});
