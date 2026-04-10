import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const MODEL = 'llama-3.3-70b-versatile';
const GROQ_API = 'https://api.groq.com/openai/v1/chat/completions';

const articleSystemPrompt = readFileSync(
  join(__dirname, '..', 'prompts', 'article-system.md'),
  'utf-8'
);
const linkedinSystemPrompt = readFileSync(
  join(__dirname, '..', 'prompts', 'linkedin-system.md'),
  'utf-8'
);

/**
 * Generate blog article + LinkedIn post using Groq API (Llama 3.3 70B).
 */
export async function generateContent(topic) {
  console.log('\n✍️  Generating blog article...');
  const article = await generateArticle(topic);

  console.log('✍️  Generating LinkedIn post...');
  const linkedinPost = await generateLinkedInPost(topic, article.title);

  return { article, linkedinPost };
}

async function generateArticle(topic) {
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

  const result = await callGroq({
    system: articleSystemPrompt,
    user: userPrompt,
    temperature: 0.7,
    maxTokens: 6000,
  });

  const article = parseJSON(result, 'article');

  // Validate — target is 1000-1400 words (see prompts/article-system.md)
  const wordCount = article.content.replace(/<[^>]+>/g, '').split(/\s+/).length;
  if (wordCount < 1000) {
    console.warn(`⚠️  Article word count low: ${wordCount} words (target: 1000-1400)`);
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

async function generateLinkedInPost(topic, articleTitle) {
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

  const result = await callGroq({
    system: linkedinSystemPrompt,
    user: userPrompt,
    temperature: 0.8,
    maxTokens: 500,
  });

  const post = parseJSON(result, 'linkedin');

  if (!post.text.includes('{ARTICLE_URL}')) {
    post.text += '\n\n👉 {ARTICLE_URL}';
  }

  const wordCount = post.text.split(/\s+/).length;
  console.log(`✅ LinkedIn post generated (${wordCount} words)`);

  return post;
}

async function callGroq({ system, user, temperature, maxTokens }) {
  const res = await fetch(GROQ_API, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${process.env.GROQ_API_KEY}`,
    },
    body: JSON.stringify({
      model: MODEL,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
      temperature,
      max_tokens: maxTokens,
      response_format: { type: 'json_object' },
    }),
  });

  if (res.status === 429) {
    console.warn('⚠️  Rate limited, waiting 60s and retrying...');
    await new Promise((r) => setTimeout(r, 60000));
    return callGroq({ system, user, temperature, maxTokens });
  }

  if (!res.ok) {
    const error = await res.text();
    throw new Error(`Groq API error ${res.status}: ${error}`);
  }

  const data = await res.json();
  return data.choices[0].message.content;
}

function parseJSON(text, label) {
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
    throw new Error(`Invalid JSON from Groq for ${label}: ${e.message}`);
  }
}
