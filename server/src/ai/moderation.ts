const BLOCKED_PATTERNS: RegExp[] = [
  /\b(porn|pornography|nsfw|hentai|erotic|nude|nudity|xxx|onlyfans|sex\s*workers?|prostitut)\b/i,
  /\b(hate\s*speech|white\s*supremac|neo-?nazi|ethnic\s*cleansing|genocide|racial\s*slur|kkk)\b/i,
  /\b(pedophil|csam|child\s*abuse)\b/i,
];

export function isTopicBlocked(topic: string): { blocked: boolean; reason?: string } {
  const trimmed = topic.trim();
  if (trimmed.length < 2) {
    return { blocked: true, reason: 'Topic must be at least 2 characters long.' };
  }
  for (const pattern of BLOCKED_PATTERNS) {
    if (pattern.test(trimmed)) {
      return {
        blocked: true,
        reason: 'This topic is not allowed. Please choose a different, family-friendly topic.',
      };
    }
  }
  return { blocked: false };
}
