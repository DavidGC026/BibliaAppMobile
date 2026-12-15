// Convert older Markdown formatting into HTML for backward compatibility
export function convertMarkdownToHtml(text: string): string {
  if (!text) return '';

  // If it already contains common HTML tags, assume it is rich text
  if (/<[a-z][^>]*>/i.test(text)) return text;

  const lines = text.split('\n');
  let inQuote = false;
  let html = '';

  lines.forEach((line) => {
    const cleanLine = line.trim();

    if (cleanLine.startsWith('>')) {
      if (!inQuote) {
        html += '<blockquote>';
        inQuote = true;
      }
      const quoteText = cleanLine.substring(1).trim()
        .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>');
      html += quoteText + '<br/>';
    } else {
      if (inQuote) {
        html += '</blockquote>';
        inQuote = false;
      }

      if (cleanLine === '') {
        html += '<br/>';
      } else {
        const paragraphText = cleanLine.replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>');
        html += `<p>${paragraphText}</p>`;
      }
    }
  });

  if (inQuote) {
    html += '</blockquote>';
  }

  return html;
}
