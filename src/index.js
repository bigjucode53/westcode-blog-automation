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

  // 5. Fetch featured image from Pexels.
  // Non-blocking: if the image step fails (Pexels down, WP media upload
  // refused by Cloudflare, etc.), we still publish the article + LinkedIn
  // post without a featured image rather than losing the whole run.
  let featuredMediaId = null;
  if (!isDryRun()) {
    try {
      featuredMediaId = await fetchFeaturedImage(article);
    } catch (err) {
      console.warn(`⚠️  Featured image step failed (non-blocking): ${err.message}`);
      console.warn('   → Publishing article without a featured image.');
    }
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
    // Log the full post text in prod so we have an audit trail of
    // what was actually posted (useful for debugging + recovery).
    console.log('\n📄 LinkedIn post content:');
    console.log('---');
    console.log(linkedinPost.text.replace('{ARTICLE_URL}', wpUrl));
    console.log('---');
    linkedInPublished = await publishToLinkedIn(linkedinPost, wpUrl);
  } else if (isDryRun()) {
    console.log('\n🧪 DRY RUN: LinkedIn publish skipped');
    console.log('📄 LinkedIn post preview (full):');
    console.log('---');
    console.log(linkedinPost.text);
    console.log('---');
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
