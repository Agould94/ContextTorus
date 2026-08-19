"""
SemanticChunker - Break text into semantically coherent chunks.

The goal is to create chunks that:
- Preserve meaning and context
- Are self-contained enough to be useful alone
- Can be recombined meaningfully
- Work well with LLM compression
"""

import re
from typing import List, Tuple, Dict, Any, Optional
from dataclasses import dataclass, field
from enum import Enum

from .token_estimator import TokenEstimator


class ChunkType(Enum):
    """Types of semantic chunks"""
    STATEMENT = "statement"         # Factual statement
    QUESTION = "question"           # Question from user
    ANSWER = "answer"               # Response to question
    INSTRUCTION = "instruction"     # Command or directive
    EXPLANATION = "explanation"     # Detailed explanation
    LIST = "list"                   # List of items
    CODE = "code"                   # Code block
    QUOTE = "quote"                 # Quoted text
    METADATA = "metadata"           # Timestamps, names, etc.


@dataclass
class SemanticChunk:
    """A semantically coherent piece of text"""
    content: str
    chunk_type: ChunkType
    token_count: int
    importance_score: float = 0.5

    # Extracted metadata
    topics: List[str] = field(default_factory=list)
    entities: List[str] = field(default_factory=list)
    sentiment: Optional[str] = None

    # Position in original
    start_pos: int = 0
    end_pos: int = 0

    def to_dict(self) -> Dict[str, Any]:
        return {
            'content': self.content,
            'chunk_type': self.chunk_type.value,
            'token_count': self.token_count,
            'importance_score': self.importance_score,
            'topics': self.topics,
            'entities': self.entities,
            'sentiment': self.sentiment
        }


class SemanticChunker:
    """
    Break text into semantically meaningful chunks.

    Uses pattern matching and heuristics to identify:
    - Questions and answers
    - Lists and enumerations
    - Code blocks
    - Topic transitions
    - Important statements
    """

    def __init__(self, token_estimator: TokenEstimator = None):
        self.token_estimator = token_estimator or TokenEstimator()

        # Patterns for chunk type detection
        self.patterns = {
            ChunkType.QUESTION: [
                r'^.*\?$',
                r'^(what|how|why|when|where|who|which|can|could|would|should|is|are|do|does|did)\b.*\?',
            ],
            ChunkType.CODE: [
                r'```[\s\S]*?```',
                r'`[^`]+`',
                r'^(\s{4}|\t).*$',
            ],
            ChunkType.LIST: [
                r'^[\s]*[-*•]\s+.+$',
                r'^[\s]*\d+[.)]\s+.+$',
                r'^[\s]*[a-z][.)]\s+.+$',
            ],
            ChunkType.QUOTE: [
                r'^>.*$',
                r'^".*"$',
                r"^'.*'$",
            ],
            ChunkType.INSTRUCTION: [
                r'^(please|could you|can you|i need|i want|make|create|build|write|implement)\b',
            ],
        }

        # Topic indicator words (for importance scoring)
        self.topic_indicators = {
            'health': ['health', 'medical', 'doctor', 'pain', 'symptom', 'medicine', 'exercise', 'diet', 'sleep'],
            'work': ['job', 'work', 'career', 'project', 'deadline', 'meeting', 'colleague', 'boss', 'salary'],
            'technical': ['code', 'programming', 'software', 'bug', 'api', 'database', 'server', 'deploy'],
            'personal': ['feel', 'think', 'believe', 'want', 'need', 'hope', 'fear', 'love', 'hate'],
            'planning': ['plan', 'goal', 'schedule', 'tomorrow', 'next week', 'deadline', 'priority'],
        }

    def chunk_text(self, text: str, max_chunk_tokens: int = 500) -> List[SemanticChunk]:
        """
        Break text into semantic chunks.

        Strategy:
        1. First pass: identify code blocks, quotes, lists
        2. Second pass: break remaining text on paragraph/sentence boundaries
        3. Third pass: merge small related chunks
        4. Fourth pass: score importance
        """
        chunks = []
        position = 0

        # Extract code blocks first (they shouldn't be split)
        code_pattern = r'```[\s\S]*?```'
        remaining_text = text
        offset = 0

        for match in re.finditer(code_pattern, text):
            # Text before code block
            pre_text = text[offset:match.start()]
            if pre_text.strip():
                chunks.extend(self._chunk_prose(pre_text, position, max_chunk_tokens))
                position += len(pre_text)

            # The code block itself
            code_content = match.group()
            token_count = self.token_estimator.estimate(code_content).token_count
            chunks.append(SemanticChunk(
                content=code_content,
                chunk_type=ChunkType.CODE,
                token_count=token_count,
                importance_score=0.7,  # Code is usually important
                start_pos=match.start(),
                end_pos=match.end()
            ))
            position = match.end()
            offset = match.end()

        # Remaining text after last code block
        if offset < len(text):
            remaining = text[offset:]
            if remaining.strip():
                chunks.extend(self._chunk_prose(remaining, position, max_chunk_tokens))

        # Score importance and extract topics
        for chunk in chunks:
            self._analyze_chunk(chunk)

        return chunks

    def _chunk_prose(self, text: str, start_pos: int, max_tokens: int) -> List[SemanticChunk]:
        """Chunk non-code text"""
        chunks = []

        # Split on paragraph boundaries
        paragraphs = re.split(r'\n\s*\n', text)
        current_pos = start_pos

        for para in paragraphs:
            para = para.strip()
            if not para:
                continue

            para_tokens = self.token_estimator.estimate(para).token_count

            if para_tokens <= max_tokens:
                # Paragraph fits in one chunk
                chunk_type = self._detect_chunk_type(para)
                chunks.append(SemanticChunk(
                    content=para,
                    chunk_type=chunk_type,
                    token_count=para_tokens,
                    start_pos=current_pos,
                    end_pos=current_pos + len(para)
                ))
            else:
                # Need to split paragraph
                chunks.extend(self._split_paragraph(para, current_pos, max_tokens))

            current_pos += len(para) + 2  # +2 for paragraph separator

        return chunks

    def _split_paragraph(self, para: str, start_pos: int, max_tokens: int) -> List[SemanticChunk]:
        """Split a long paragraph into smaller chunks"""
        chunks = []

        # Split on sentences
        sentences = re.split(r'(?<=[.!?])\s+', para)
        current_chunk = []
        current_tokens = 0
        current_pos = start_pos

        for sentence in sentences:
            sent_tokens = self.token_estimator.estimate(sentence).token_count

            if current_tokens + sent_tokens > max_tokens and current_chunk:
                # Flush current chunk
                chunk_text = ' '.join(current_chunk)
                chunk_type = self._detect_chunk_type(chunk_text)
                chunks.append(SemanticChunk(
                    content=chunk_text,
                    chunk_type=chunk_type,
                    token_count=current_tokens,
                    start_pos=current_pos,
                    end_pos=current_pos + len(chunk_text)
                ))
                current_pos += len(chunk_text) + 1
                current_chunk = []
                current_tokens = 0

            current_chunk.append(sentence)
            current_tokens += sent_tokens

        # Flush remaining
        if current_chunk:
            chunk_text = ' '.join(current_chunk)
            chunk_type = self._detect_chunk_type(chunk_text)
            chunks.append(SemanticChunk(
                content=chunk_text,
                chunk_type=chunk_type,
                token_count=current_tokens,
                start_pos=current_pos,
                end_pos=current_pos + len(chunk_text)
            ))

        return chunks

    def _detect_chunk_type(self, text: str) -> ChunkType:
        """Detect the type of a chunk based on patterns"""
        text_lower = text.lower().strip()

        # Check each pattern type
        for chunk_type, patterns in self.patterns.items():
            for pattern in patterns:
                if re.search(pattern, text_lower, re.MULTILINE | re.IGNORECASE):
                    return chunk_type

        # Default based on content characteristics
        if '?' in text:
            return ChunkType.QUESTION
        elif any(text_lower.startswith(word) for word in ['because', 'therefore', 'so', 'this means']):
            return ChunkType.EXPLANATION

        return ChunkType.STATEMENT

    def _analyze_chunk(self, chunk: SemanticChunk) -> None:
        """Analyze chunk for topics, entities, and importance"""
        text_lower = chunk.content.lower()

        # Extract topics
        for topic, indicators in self.topic_indicators.items():
            if any(ind in text_lower for ind in indicators):
                chunk.topics.append(topic)

        # Simple entity extraction (capitalized words)
        entities = re.findall(r'\b[A-Z][a-z]+(?:\s+[A-Z][a-z]+)*\b', chunk.content)
        chunk.entities = list(set(entities))[:10]  # Limit to 10

        # Calculate importance score
        importance = 0.5  # Base score

        # Questions and answers are usually important
        if chunk.chunk_type in [ChunkType.QUESTION, ChunkType.ANSWER]:
            importance += 0.2

        # Instructions are important
        if chunk.chunk_type == ChunkType.INSTRUCTION:
            importance += 0.15

        # Having topics increases importance
        importance += len(chunk.topics) * 0.05

        # Having entities increases importance
        importance += min(len(chunk.entities) * 0.02, 0.1)

        # Longer chunks that aren't lists are often more important
        if chunk.chunk_type != ChunkType.LIST and chunk.token_count > 100:
            importance += 0.1

        chunk.importance_score = min(importance, 1.0)

    def chunk_conversation(self, messages: List[Dict[str, Any]],
                          max_chunk_tokens: int = 500) -> List[SemanticChunk]:
        """
        Chunk a conversation, preserving message boundaries.

        Each message becomes at least one chunk, maintaining
        the Q&A structure of conversations.
        """
        all_chunks = []

        for i, msg in enumerate(messages):
            content = msg.get('content', '')
            role = msg.get('role', 'user')

            # Chunk this message
            message_chunks = self.chunk_text(content, max_chunk_tokens)

            # Adjust chunk types based on role
            for chunk in message_chunks:
                if role == 'assistant':
                    if chunk.chunk_type == ChunkType.STATEMENT:
                        # Responses to questions become answers
                        if i > 0 and messages[i-1].get('role') == 'user':
                            prev_content = messages[i-1].get('content', '')
                            if '?' in prev_content:
                                chunk.chunk_type = ChunkType.ANSWER

                all_chunks.append(chunk)

        return all_chunks

    def merge_related_chunks(self, chunks: List[SemanticChunk],
                            max_chunk_tokens: int = 1000) -> List[SemanticChunk]:
        """
        Merge small related chunks to reduce fragmentation.

        Chunks are merged if they:
        - Share topics
        - Are adjacent
        - Combined size fits within limit
        """
        if len(chunks) <= 1:
            return chunks

        merged = []
        current = chunks[0]

        for next_chunk in chunks[1:]:
            # Check if mergeable
            combined_tokens = current.token_count + next_chunk.token_count
            shared_topics = set(current.topics) & set(next_chunk.topics)

            can_merge = (
                combined_tokens <= max_chunk_tokens and
                (shared_topics or current.chunk_type == next_chunk.chunk_type)
            )

            if can_merge:
                # Merge chunks
                current = SemanticChunk(
                    content=current.content + '\n\n' + next_chunk.content,
                    chunk_type=current.chunk_type,
                    token_count=combined_tokens,
                    importance_score=max(current.importance_score, next_chunk.importance_score),
                    topics=list(set(current.topics + next_chunk.topics)),
                    entities=list(set(current.entities + next_chunk.entities))[:10],
                    start_pos=current.start_pos,
                    end_pos=next_chunk.end_pos
                )
            else:
                merged.append(current)
                current = next_chunk

        merged.append(current)
        return merged
