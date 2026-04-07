/**
 * WordPress REST API publisher.
 * Uses Application Passwords (Basic Auth).
 */

const WP_API_BASE = () => `${process.env.WP_URL}/wp-json/wp/v2`;

function getAuthHeader() {
  const credentials = `${process.env.WP_USER}:${process.env.WP_APP_PASSWORD}`;
  const encoded = Buffer.from(credentials).toString('base64');
  return `Basic ${encoded}`;
}

/**
 * Publish a post to WordPress.
 * Returns the published post URL.
 */
export async function publishToWordPress(article, featuredMediaId) {
  const categoryId = await resolveCategoryId(article.category);
  const tagIds = await resolveTagIds(article.tags);

  console.log(`📝 Publishing to WordPress: "${article.title}"`);

  const res = await fetch(`${WP_API_BASE()}/posts`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: getAuthHeader(),
    },
    body: JSON.stringify({
      title: article.title,
      slug: article.slug,
      content: article.content,
      excerpt: article.excerpt,
      status: 'publish',
      categories: categoryId ? [categoryId] : [],
      tags: tagIds,
      featured_media: featuredMediaId || 0,
      meta: {
        _yoast_wpseo_metadesc: article.metaDescription,
      },
    }),
  });

  if (!res.ok) {
    const error = await res.text();
    throw new Error(`WordPress API error ${res.status}: ${error}`);
  }

  const post = await res.json();
  console.log(`✅ Published: ${post.link}`);

  return post.link;
}

/**
 * Resolve category slug to ID. Creates it if it doesn't exist.
 */
async function resolveCategoryId(slug) {
  if (!slug) return null;

  const categorySlug = slug.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

  const res = await fetch(`${WP_API_BASE()}/categories?slug=${categorySlug}`, {
    headers: { Authorization: getAuthHeader() },
  });

  if (!res.ok) {
    console.warn(`⚠️  Could not fetch categories: ${res.status}`);
    return null;
  }

  const categories = await res.json();
  if (categories.length > 0) return categories[0].id;

  // Create category
  const createRes = await fetch(`${WP_API_BASE()}/categories`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: getAuthHeader(),
    },
    body: JSON.stringify({ name: slug, slug: categorySlug }),
  });

  if (!createRes.ok) {
    console.warn(`⚠️  Could not create category "${slug}": ${createRes.status}`);
    return null;
  }

  const created = await createRes.json();
  console.log(`📁 Created category: ${slug} (ID: ${created.id})`);
  return created.id;
}

/**
 * Resolve tag names to IDs. Creates tags that don't exist yet.
 */
async function resolveTagIds(tags) {
  if (!tags || tags.length === 0) return [];

  const ids = await Promise.all(
    tags.map(async (tagName) => {
      const slug = tagName
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/\s+/g, '-');

      const res = await fetch(`${WP_API_BASE()}/tags?slug=${slug}`, {
        headers: { Authorization: getAuthHeader() },
      });

      if (res.ok) {
        const existing = await res.json();
        if (existing.length > 0) return existing[0].id;
      }

      // Create tag
      const createRes = await fetch(`${WP_API_BASE()}/tags`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: getAuthHeader(),
        },
        body: JSON.stringify({ name: tagName, slug }),
      });

      if (!createRes.ok) {
        console.warn(`⚠️  Could not create tag "${tagName}": ${createRes.status}`);
        return null;
      }

      const created = await createRes.json();
      console.log(`🏷️  Created tag: ${tagName} (ID: ${created.id})`);
      return created.id;
    })
  );

  return ids.filter(Boolean);
}
