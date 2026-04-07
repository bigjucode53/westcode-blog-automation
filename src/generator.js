import Anthropic from '@anthropic-ai/sdk';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const MODEL = 'claude-sonnet-4-6-20250514';

const articleSystemPrompt = readFileSync(
  join(__dirname, '..', 'prompts', 'article-system.md'),
  'utf-8'
);
const linkedinSystemPrompt = readFileSync(
  join(__dirname, '..', 'prompts', 'linkedin-system.md'),
  'utf-8'
);

/**
 * Generate blog article + LinkedIn post using Claude API.
 */
export async function generateContent(topic) {
  const client = new Anthropic();

  console.log('\n✍️  Generating blog article...');
  const article = await generateArticle(client, topic);

  console.log('✍️  Generating LinkedIn post...');
  const linkedinPost = await generateLinkedInPost(client, topic, article.title);

  return { article, linkedinPost };
}

async function generateArticle(client, topic) {
  const userPrompt = [
    `Écris un article de blog sur le sujet suivant, tiré de Hacker News :`,
    ``,
    `**Titre HN :** ${topic.title}`,
    `**URL source :** ${topic.url}`,
    `**Score HN :** ${topic.score} points, ${topic.descendants} commentaires`,
    `**Lien HN :** ${topic.hnUrl}`,
    ``,
    `Analyse le sujet, apporte ton expertise technique, et rédige un article complet.`,
    `N'hésite pas à donner ton avis et à contextualiser pour un public francophone.`,
  ].join('\n');

  const result = await callClaude(client, {
    system: articleSystemPrompt,
    user: userPrompt,
    maxTokens: 4000,
    temperature: 0.7,
  });

  const article = parseJSON(result, 'article');

  // Validate
  const wordCount = article.content.replace(/<[^>]+>/g, '').split(/\s+/).length;
  if (wordCount < 600) {
    console.warn(`⚠️  Article word count low: ${wordCount} words (min 600)`);
  }

  if (!article.content.includes('wp:')) {
    throw new Error('Article content missing Gutenberg blocks');
  }

  const validCategories = ['Tech', 'Tendances', 'Conseils'];
  if (!validCategories.includes(article.category)) {
    console.warn(`⚠️  Unknown category "${article.category}", defaulting to "Tech"`);
    article.category = 'Tech';
  }

  console.log(`✅ Article generated: "${article.title}" (${wordCount} words)`);
  return article;
}

async function generateLinkedInPost(client, topic, articleTitle) {
  const userPrompt = [
    `Écris un post LinkedIn pour promouvoir cet article de blog :`,
    ``,
    `**Titre de l'article :** ${articleTitle}`,
    `**Sujet original (HN) :** ${topic.title}`,
    `**URL source :** ${topic.url}`,
    ``,
    `Le post doit donner envie de lire l'article complet.`,
    `Utilise {ARTICLE_URL} comme placeholder pour le lien.`,
  ].join('\n');

  const result = await callClaude(client, {
    system: linkedinSystemPrompt,
    user: userPrompt,
    maxTokens: 500,
    temperature: 0.8,
  });

  const post = parseJSON(result, 'linkedin');

  if (!post.text.includes('{ARTICLE_URL}')) {
    post.text += '\n\n👉 {ARTICLE_URL}';
  }

  const wordCount = post.text.split(/\s+/).length;
  console.log(`✅ LinkedIn post generated (${wordCount} words)`);

  return post;
}

async function callClaude(client, { system, user, maxTokens, temperature }) {
  const response = await client.messages.create({
    model: MODEL,
    max_tokens: maxTokens,
    temperature,
    system,
    messages: [{ role: 'user', content: user }],
  });

  return response.content[0].text;
}

function parseJSON(text, label) {
  // Try to extract JSON from the response (handle markdown code blocks)
  let jsonStr = text.trim();

  // Remove markdown code fences if present
  const jsonMatch = jsonStr.match(/```(?:json)?\s*\n?([\s\S]*?)\n?\s*```/);
  if (jsonMatch) {
    jsonStr = jsonMatch[1].trim();
  }

  try {
    return JSON.parse(jsonStr);
  } catch (e) {
    console.error(`❌ Failed to parse ${label} JSON:`);
    console.error(`Raw response (first 500 chars): ${text.slice(0, 500)}`);
    throw new Error(`Invalid JSON from Claude for ${label}: ${e.message}`);
  }
}
