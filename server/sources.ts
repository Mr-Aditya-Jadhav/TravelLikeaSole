export const broadPage = (name: string) =>
  /\?|\bhow (?:much|many|long|to)\b|\bmoney\b|\bbudget\b|\btop\s+\d|\bbest\s+\d|\bbest\b.*\b(?:restaurants|things|places)\b|restaurants in|things to do|places to (?:visit|see)|what to do|(?:^|[\s:(])guides?\b|\bitinerar(?:y|ies)\b|travel planning|\btips\b|official tourism|tourism board|homepage|\bcalendar\b|vacation packages?/i.test(
    name,
  );
export const referenceOnly = (title: string, url: string) =>
  broadPage(title) ||
  url === 'https://www.japan-guide.com/e/e2158.html' ||
  /wikivoyage\.org\/wiki\//i.test(url);
