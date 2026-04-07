/**
 * Pexels API — fetch a relevant featured image for the article.
 */

const PEXELS_API = 'https://api.pexels.com/v1';

/**
 * Search Pexels for a relevant photo, download it, upload to WordPress.
 * Returns the WP media ID, or null if Pexels is not configured.
 */
export async function fetchFeaturedImage(article) {
  const apiKey = process.env.PEXELS_API_KEY;
  if (!apiKey) {
    console.log('⏭️  Pexels: skipped (no API key configured)');
    return null;
  }

  // Build search query from tags
  const query = article.tags.slice(0, 3).join(' ') + ' technology';
  console.log(`🖼️  Searching Pexels for: "${query}"`);

  const searchUrl = `${PEXELS_API}/search?query=${encodeURIComponent(query)}&per_page=1&orientation=landscape`;
  const res = await fetch(searchUrl, {
    headers: { Authorization: apiKey },
  });

  if (!res.ok) {
    console.warn(`⚠️  Pexels search failed: ${res.status}`);
    return null;
  }

  const data = await res.json();
  if (!data.photos || data.photos.length === 0) {
    console.warn('⚠️  No Pexels results found');
    return null;
  }

  const photo = data.photos[0];
  const imageUrl = photo.src.large2x;
  const photographer = photo.photographer;

  console.log(`📸 Found: photo by ${photographer}`);

  // Download the image
  const imgRes = await fetch(imageUrl);
  if (!imgRes.ok) {
    console.warn(`⚠️  Failed to download image: ${imgRes.status}`);
    return null;
  }
  const imgBuffer = Buffer.from(await imgRes.arrayBuffer());

  // Upload to WordPress
  const mediaId = await uploadToWordPress(imgBuffer, article.slug, photographer, photo.url);
  return mediaId;
}

/**
 * Upload image buffer to WordPress media library.
 */
async function uploadToWordPress(buffer, slug, photographer, photoUrl) {
  const credentials = `${process.env.WP_USER}:${process.env.WP_APP_PASSWORD}`;
  const encoded = Buffer.from(credentials).toString('base64');

  const filename = `${slug}-featured.jpg`;
  const caption = `Photo by <a href="${photoUrl}">${photographer}</a> on <a href="https://www.pexels.com">Pexels</a>`;

  const res = await fetch(`${process.env.WP_URL}/wp-json/wp/v2/media`, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${encoded}`,
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Content-Type': 'image/jpeg',
    },
    body: buffer,
  });

  if (!res.ok) {
    const error = await res.text();
    console.warn(`⚠️  Failed to upload image to WP: ${res.status} — ${error}`);
    return null;
  }

  const media = await res.json();
  console.log(`✅ Image uploaded to WP (ID: ${media.id})`);

  // Set caption for Pexels attribution
  await fetch(`${process.env.WP_URL}/wp-json/wp/v2/media/${media.id}`, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${encoded}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ caption: { raw: caption } }),
  });

  return media.id;
}
