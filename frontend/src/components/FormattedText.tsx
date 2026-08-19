// Minimal markdown renderer for agent answers — paragraphs, bullet and
// numbered lists, **bold**, and `code`. Hand-rolled so model output is never
// interpreted as HTML and the bundle carries no markdown dependency.

import React from 'react';

function renderInline(text: string, keyBase: string): React.ReactNode[] {
  // Split on **bold** and `code` spans, preserving order
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return parts.map((part, i) => {
    if (part.startsWith('**') && part.endsWith('**')) {
      return <strong key={`${keyBase}_${i}`} className="text-white font-semibold">{part.slice(2, -2)}</strong>;
    }
    if (part.startsWith('`') && part.endsWith('`')) {
      return <code key={`${keyBase}_${i}`} className="px-1 py-0.5 rounded bg-[#1a1a24] text-[#ffd9a0] text-[11px] font-mono">{part.slice(1, -1)}</code>;
    }
    return part;
  });
}

const BULLET = /^\s*[-•*]\s+/;
const NUMBERED = /^\s*\d+[.)]\s+/;

const FormattedText: React.FC<{ text: string; className?: string }> = ({ text, className }) => {
  const lines = text.split('\n');
  const blocks: React.ReactNode[] = [];
  let buffer: string[] = [];
  let listBuffer: { ordered: boolean; items: string[] } | null = null;
  let key = 0;

  const flushParagraph = () => {
    const joined = buffer.join(' ').trim();
    if (joined) {
      blocks.push(
        <p key={key++} className="text-sm text-gray-200 leading-relaxed">
          {renderInline(joined, `p${key}`)}
        </p>
      );
    }
    buffer = [];
  };

  const flushList = () => {
    if (listBuffer && listBuffer.items.length > 0) {
      const items = listBuffer.items.map((item, i) => (
        <li key={i} className="text-sm text-gray-200 leading-relaxed">
          {renderInline(item, `li${key}_${i}`)}
        </li>
      ));
      blocks.push(
        listBuffer.ordered
          ? <ol key={key++} className="list-decimal pl-5 space-y-1">{items}</ol>
          : <ul key={key++} className="list-disc pl-5 space-y-1 marker:text-[#ffd9a0]">{items}</ul>
      );
    }
    listBuffer = null;
  };

  for (const line of lines) {
    const isBullet = BULLET.test(line);
    const isNumbered = NUMBERED.test(line);
    if (isBullet || isNumbered) {
      flushParagraph();
      if (!listBuffer || listBuffer.ordered !== isNumbered) {
        flushList();
        listBuffer = { ordered: isNumbered, items: [] };
      }
      listBuffer.items.push(line.replace(isBullet ? BULLET : NUMBERED, '').trim());
    } else if (line.trim() === '') {
      flushParagraph();
      flushList();
    } else {
      flushList();
      buffer.push(line);
    }
  }
  flushParagraph();
  flushList();

  return <div className={`space-y-2.5 ${className ?? ''}`}>{blocks}</div>;
};

export default FormattedText;
