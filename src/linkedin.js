/**
 * LinkedIn Posts API publisher.
 * Uses OAuth2 access token (expires every 60 days).
 */

const LINKEDIN_API = 'https://api.linkedin.com/rest/posts';

/**
 * Publish a post to LinkedIn.
 * Replaces {ARTICLE_URL} placeholder with the actual WordPress URL.
 * Skips silently if LinkedIn credentials are not configured.
 */
export async function publishToLinkedIn(linkedinPost, articleUrl) {
  const accessToken = process.env.LINKEDIN_ACCESS_TOKEN;
  const personId = process.env.LINKEDIN_PERSON_ID;

  if (!accessToken || !personId) {
    console.log('⏭️  LinkedIn: skipped (no credentials configured)');
    return false;
  }

  const text = linkedinPost.text.replace(/\{ARTICLE_URL\}/g, articleUrl);

  console.log('📣 Publishing to LinkedIn...');

  const res = await fetch(LINKEDIN_API, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
      'X-Restli-Protocol-Version': '2.0.0',
      'LinkedIn-Version': '202603',
    },
    body: JSON.stringify({
      author: `urn:li:person:${personId}`,
      commentary: text,
      visibility: 'PUBLIC',
      distribution: {
        feedDistribution: 'MAIN_FEED',
        targetEntities: [],
        thirdPartyDistributionChannels: [],
      },
      lifecycleState: 'PUBLISHED',
    }),
  });

  if (res.status === 401) {
    console.warn('⚠️  LinkedIn token expired (401). Skipping — please refresh your token.');
    return false;
  }

  if (!res.ok) {
    const error = await res.text();
    console.error(`❌ LinkedIn API error ${res.status}: ${error}`);
    return false;
  }

  console.log('✅ LinkedIn post published!');
  return true;
}
